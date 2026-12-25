import { v4 as uuidv4 } from "uuid"
import { HostRegistryInfo } from "@/registry"
import { Logger } from "@/shared/services/Logger"
import type { StorageContext } from "@/shared/storage"

/*
 * Local per-installation identifier used to correlate local logs and hook
 * runs. It is generated locally and never sent to a reporting service.
 */
let _distinctId = ""
let _deviceId = ""

export async function initializeDistinctId(_storage?: StorageContext, uuid: () => string = uuidv4): Promise<void> {
	const distinctId = uuid()
	_deviceId = distinctId
	setDistinctId(distinctId)
	await HostRegistryInfo.init(distinctId)
	Logger.log("[DistinctId] initialized:", distinctId)
}

export function setDistinctId(newId: string) {
	_distinctId = newId
}

export function getDistinctId() {
	if (!_distinctId) {
		Logger.debug("[DistinctId] Not initialized. Call initializeDistinctId() first.")
	}
	return _distinctId
}

export function getDeviceId() {
	return _deviceId
}
