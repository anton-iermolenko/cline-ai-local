import { ClineError, ClineErrorType, MODEL_NOT_FOUND_GUIDANCE } from "@shared/ClineError"
import type { ClineMessage } from "@shared/ExtensionMessage"
import { memo } from "react"

interface ErrorRowProps {
	message: ClineMessage
	errorType: "error" | "mistake_limit_reached" | "diff_error" | "clineignore_error"
	apiRequestFailedMessage?: string
	apiReqStreamingFailedMessage?: string
	retryFailedRequest?: () => Promise<boolean>
}

const ErrorRow = memo((props: ErrorRowProps) => {
	const { message, errorType, apiRequestFailedMessage, apiReqStreamingFailedMessage } = props
	const rawApiError = apiRequestFailedMessage || apiReqStreamingFailedMessage

	const renderErrorContent = () => {
		switch (errorType) {
			case "error":
			case "mistake_limit_reached": {
				if (rawApiError) {
					const clineError = ClineError.parse(rawApiError)
					const errorMessage = clineError?._error?.message || clineError?.message || rawApiError
					const requestId = clineError?._error?.request_id
					const providerId = clineError?.providerId || clineError?._error?.providerId
					const errorCode = clineError?._error?.code

					if (clineError?.isErrorType(ClineErrorType.QuotaExceeded)) {
						const detailMessage = clineError?._error?.details?.message || errorMessage
						return <p className="m-0 whitespace-pre-wrap text-error wrap-anywhere">{detailMessage}</p>
					}

					const notFoundGuidance =
						clineError?.isErrorType(ClineErrorType.NotFound) && !errorMessage.includes(MODEL_NOT_FOUND_GUIDANCE)
							? `The model or endpoint was not found. ${MODEL_NOT_FOUND_GUIDANCE}`
							: undefined

					return (
						<p className="m-0 whitespace-pre-wrap text-error wrap-anywhere flex flex-col gap-3">
							<header>
								{providerId && <span className="uppercase">[{providerId}] </span>}
								{errorCode && <span>{errorCode}</span>}
								{errorMessage}
								{requestId && <div>Request ID: {requestId}</div>}
							</header>
							{notFoundGuidance && <div>{notFoundGuidance}</div>}
							{errorMessage?.toLowerCase()?.includes("powershell") && (
								<div>
									It seems like you're having Windows PowerShell issues, please see this{" "}
									<a
										className="underline text-inherit"
										href="https://github.com/cline/cline/wiki/TroubleShooting-%E2%80%90-%22PowerShell-is-not-recognized-as-an-internal-or-external-command%22">
										troubleshooting guide
									</a>
									.
								</div>
							)}
							{errorMessage !== rawApiError && <div>{rawApiError}</div>}
						</p>
					)
				}
				return <p className="m-0 mt-0 whitespace-pre-wrap text-error wrap-anywhere">{message.text}</p>
			}
			case "diff_error":
				return (
					<div className="flex flex-col p-2 rounded text-xs opacity-80 bg-quote text-foreground">
						<div>The model used search patterns that don't match anything in the file. Retrying...</div>
					</div>
				)
			case "clineignore_error":
				return (
					<div className="flex flex-col p-2 rounded text-xs opacity-80 bg-quote text-foreground">
						<div>
							Klynt tried to access <code>{message.text}</code> which is blocked by the <code>.clineignore</code>
							file.
						</div>
					</div>
				)
			default:
				return null
		}
	}

	return renderErrorContent()
})

export default ErrorRow
