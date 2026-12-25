#!/usr/bin/env python3
"""Run/resume goal.md headlessly, request a graceful stop, or inspect its board."""

import argparse
from collections import Counter
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time


def now():
    return datetime.now(timezone.utc).isoformat()


def goal_paths(project):
    project = project.resolve(strict=True)
    goal = (project / 'goal.md').resolve(strict=True)
    key = hashlib.sha256(json.dumps([str(project), str(goal)], separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()
    directory = project / '.cline-goals' / key[:12]
    return goal, directory, key


def request_text(text):
    frontmatter = re.match(r'\A---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)', text)
    if not frontmatter:
        raise ValueError('goal.md needs an opening and closing YAML front matter boundary')
    body = text[frontmatter.end():]
    opening = list(re.finditer(r'^<newRequirements>[ \t]*$', body, re.M))
    closing = list(re.finditer(r'^</newRequirements>[ \t]*$', body, re.M))
    if len(opening) != 1 or len(closing) != 1 or opening[0].end() >= closing[0].start():
        raise ValueError('goal.md needs exactly one ordered newRequirements boundary pair')
    block = body[opening[0].end():closing[0].start()]
    block = re.sub(r'<!--[\s\S]*?-->', '', block)
    if '<!--' in block or '-->' in block:
        raise ValueError('Close the editing comment inside newRequirements before running')
    return block.strip()


def read_json(path):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return {}


def save_json(path, data):
    temporary = path.with_name(path.name + f'.{os.getpid()}.tmp')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as stream:
        json.dump(data, stream, indent=2)
        stream.write('\n')
    os.replace(temporary, path)


def process_identity(pid):
    try:
        path = Path('/proc') / str(pid)
        # Fields after the final ')' start at field 3; starttime is field 22.
        fields = (path / 'stat').read_text().rsplit(')', 1)[1].split()
        if fields[0] == 'Z' or path.stat().st_uid != os.getuid():
            return None
        return fields[19]
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        return None


def managed_process(state, project):
    pid = state.get('supervisorPid')
    if not isinstance(pid, int) or process_identity(pid) != state.get('supervisorStart'):
        return None
    try:
        args = (Path('/proc') / str(pid) / 'cmdline').read_bytes().decode().split('\0')
        if '--_worker' not in args or str(project) not in args or str(Path(__file__).resolve()) not in args:
            return None
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        return None
    return pid


def error_message(line, stderr=False):
    line = line.strip()
    if not line:
        return None
    try:
        record = json.loads(line)
    except ValueError:
        if stderr and not re.search(r'Warning:|DeprecationWarning|ExperimentalWarning', line):
            return line
        return None
    if not isinstance(record, dict):
        return None
    event = record.get('event', record)
    if not isinstance(event, dict):
        return None
    if event.get('type') == 'agent_event':
        event = event.get('event', {})
    kind = event.get('type')
    value = None
    if kind in ('error', 'run_failed'):
        value = event.get('error') or event.get('message') or event.get('run', {}).get('error')
    elif kind == 'content_end' and event.get('error'):
        value = event['error']
    elif kind == 'run_result' and event.get('finishReason') not in ('completed', 'aborted'):
        value = event.get('text') or f"Run ended: {event.get('finishReason')}"
    elif isinstance(event.get('level'), int) and event['level'] >= 50:
        value = event.get('msg') or event.get('message') or event.get('err')
    if isinstance(value, dict):
        value = value.get('message') or json.dumps(value, ensure_ascii=False)
    return str(value) if value else None


def launch(project):
    goal, directory, key = goal_paths(project)
    ask = request_text(goal.read_text(encoding='utf-8'))
    if not ask:
        print('No new requirements; nothing to run.')
        return 0
    executable = shutil.which(os.environ.get('CLINE_GOAL_CLI', 'cline'))
    if not executable:
        raise ValueError('Cannot find the existing cline wrapper on PATH')
    # Probe only; Cline itself takes the authoritative lock when it opens the goal.
    with socket.socket() as probe:
        try:
            probe.bind(('127.0.0.1', 20000 + int(key[:6], 16) % 20000))
        except OSError as error:
            raise ValueError('This goal is already open, or its lock port is occupied. Exit its interactive Cline session before starting headless.') from error
    control = directory / 'launcher'
    control.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (control / 'runner.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise ValueError('A managed headless run is already active') from error
        child = subprocess.Popen(
            [sys.executable, str(Path(__file__).resolve()), '--_worker', '--project', str(project), '--lock-fd', str(lock.fileno()), '--cli', executable],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True, pass_fds=(lock.fileno(),), cwd=project,
        )
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        state = read_json(control / 'run.json')
        if state.get('supervisorPid') == child.pid:
            if state['status'] == 'failed':
                raise ValueError(f"Headless startup failed; see {state['errorLog']}")
            print(f"Headless goal started: PID {child.pid}\nErrors: {state['errorLog']}")
            return 0
        if child.poll() is not None:
            raise ValueError(f'Headless supervisor exited during startup; inspect {control}')
        time.sleep(0.05)
    raise ValueError(f'Supervisor PID {child.pid} has not confirmed startup; inspect {control} before retrying')


def supervise(project, lock_fd, executable):
    # Keep the inherited flock alive for the entire detached run.
    with os.fdopen(lock_fd, 'a'):
        goal, directory, _ = goal_paths(project)
        control = directory / 'launcher'
        run_id = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S') + f'-{os.getpid()}'
        error_log = control / f'errors-{run_id}.jsonl'
        snapshot = control / f'ask-{run_id}.md'
        ask = request_text(goal.read_text(encoding='utf-8'))
        snapshot.write_text(ask + '\n')
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        signal.signal(signal.SIGINT, lambda *_: stop.set())
        state = dict(status='starting', supervisorPid=os.getpid(), supervisorStart=process_identity(os.getpid()),
                     project=str(project), goal=str(goal), startedAt=now(), askSnapshot=str(snapshot),
                     askSha256=hashlib.sha256(ask.encode()).hexdigest(), errorLog=str(error_log))
        save_json(control / 'run.json', state)
        if not ask:
            state.update(status='completed', finishedAt=now(), exitCode=0)
            save_json(control / 'run.json', state)
            return
        log_lock = threading.Lock()

        def log_error(message):
            with log_lock:
                fd = os.open(error_log, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
                with os.fdopen(fd, 'a') as stream:
                    stream.write(json.dumps(dict(ts=now(), message=message), ensure_ascii=False) + '\n')

        def drain(stream, is_stderr):
            with stream:
                for line in stream:
                    message = error_message(line, is_stderr)
                    if message:
                        log_error(message)

        try:
            env = dict(os.environ, CLINE_LOG_LEVEL='error', CLINE_LOG_PATH=str(control / f'runtime-errors-{run_id}.log'))
            prompt = 'Read the current goal.md and follow its coordinator entry point to run or resume this project.'
            child = subprocess.Popen(
                [executable, '--goal', goal.name, '--json', '--auto-approve', 'true', prompt],
                cwd=project, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace',
            )
            state.update(status='running', clinePid=child.pid)
            save_json(control / 'run.json', state)
            readers = [threading.Thread(target=drain, args=(stream, is_stderr), daemon=True)
                       for stream, is_stderr in ((child.stdout, False), (child.stderr, True))]
            for reader in readers:
                reader.start()
            sent_stop = False
            while child.poll() is None:
                if stop.is_set() and not sent_stop:
                    child.send_signal(signal.SIGTERM)
                    sent_stop = True
                    state.update(status='stopping', stopRequestedAt=now())
                    save_json(control / 'run.json', state)
                time.sleep(0.1)
            for reader in readers:
                reader.join(timeout=1)
            state.update(status='stopped' if sent_stop else ('completed' if child.returncode == 0 else 'failed'),
                         exitCode=child.returncode, finishedAt=now())
            if child.returncode and not sent_stop:
                log_error(f'Cline exited with status {child.returncode}; the active ask is retained for recovery.')
        except Exception as error:
            log_error(str(error))
            state.update(status='failed', finishedAt=now())
        save_json(control / 'run.json', state)


def stop_run(project):
    _, directory, _ = goal_paths(project)
    state = read_json(directory / 'launcher/run.json')
    pid = managed_process(state, project)
    if not pid or state.get('status') not in ('starting', 'running', 'stopping'):
        print('No managed headless run is active.')
        return 0
    if state.get('status') != 'stopping':
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            print('The headless run has already stopped.')
            return 0
    print(f'Graceful stop requested for PID {pid}. The ask and board are preserved; no force-kill is used.')
    return 0


def show_status(project):
    goal, directory, _ = goal_paths(project)
    print(f'Project: {project}\nGoal: {goal}')
    run = read_json(directory / 'launcher/run.json')
    if not run:
        print('Headless: not started by this helper.')
        return
    active = managed_process(run, project)
    status = run.get('status', 'unknown')
    if status in ('starting', 'running', 'stopping') and not active:
        status = 'not running (previous supervisor exited; saved state retained)'
    print(f"Headless: {status}")
    if active:
        print(f'Supervisor PID: {active}')
    if run.get('errorLog'):
        print(f"Errors: {run['errorLog']}")
    if run.get('exitCode') is not None:
        print(f"Exit code: {run['exitCode']}")


def show_board(path, open_only=False, details=False):
    board = read_json(path)
    if board.get('version') != 1 or not isinstance(board.get('state', {}).get('tasks'), list):
        raise ValueError(f'Cannot read a supported goal board from {path}')
    state = board['state']
    tasks = state['tasks']
    counts = Counter(task['status'] for task in tasks)
    order = ['in_progress', 'blocked', 'pending', 'completed']
    updated = datetime.fromtimestamp(path.stat().st_mtime).astimezone()
    print(f'Board: {path}\nUpdated: {updated:%Y-%m-%d %H:%M:%S %Z}')
    print(f'Total: {len(tasks)} | ' + ' | '.join(f'{status}: {counts[status]}' for status in order))
    run = read_json(path.parent / 'launcher/run.json')
    if run:
        print(f"Headless: {run['status']} | Errors: {run['errorLog']}")
    rows = [task for task in tasks if not open_only or task['status'] != 'completed']
    rows.sort(key=lambda task: (order.index(task['status']) if task['status'] in order else 4, task['id']))
    latest = {entry.get('taskId'): entry for entry in state.get('missionLog', [])}
    print(f"\n{'ID':<12} {'STATUS':<12} {'OWNER':<18} TITLE\n" + '-' * 90)
    for task in rows:
        title = ' '.join(task['title'].split())
        print(f"{task['id']:<12} {task['status']:<12} {task.get('assignee') or '-':<18} {title}")
        if task.get('dependsOn'):
            print('  Depends on: ' + ', '.join(task['dependsOn']))
        if details:
            if task.get('summary'):
                print('  Result: ' + ' '.join(task['summary'].split()))
            if latest.get(task['id']):
                entry = latest[task['id']]
                print(f"  Latest ({entry.get('ts', '?')}): " + ' '.join(entry.get('summary', '').split()))
    if not rows:
        print('No open tasks.' if open_only else 'No tasks.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--board', type=Path, help='Board JSON path (display only)')
    parser.add_argument('--open-only', action='store_true', help='Hide completed tasks')
    parser.add_argument('--details', action='store_true', help='Include latest task notes')
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--headless', '--start', action='store_true', help='Run/resume active goal.md requirements detached, capturing errors only')
    action.add_argument('--stop', action='store_true', help='Request graceful stop of this script\'s headless run')
    action.add_argument('--status', action='store_true', help='Show managed run status without listing tasks')
    parser.add_argument('--_worker', action='store_true', help=argparse.SUPPRESS)
    parser.add_argument('--lock-fd', type=int, help=argparse.SUPPRESS)
    parser.add_argument('--cli', help=argparse.SUPPRESS)
    args = parser.parse_args()
    try:
        project = args.project.resolve(strict=True)
        if args._worker:
            supervise(project, args.lock_fd, args.cli)
            return 0
        if args.board and (args.headless or args.stop or args.status):
            raise ValueError('--board is a display option; use --project to select a goal run')
        if args.headless:
            return launch(project)
        if args.stop:
            return stop_run(project)
        if args.status:
            show_status(project)
            return 0
        _, directory, _ = goal_paths(project)
        path = args.board or directory / 'board.json'
        if not args.board and not path.exists():
            show_status(project)
            print(f'Board has not been created yet. It will appear after the first Cline goal run.\nExpected board: {path}')
            return 0
        show_board(path, args.open_only, args.details)
        return 0
    except (OSError, ValueError, TypeError) as error:
        parser.exit(1, f'{error}\n')


if __name__ == '__main__':
    raise SystemExit(main())
