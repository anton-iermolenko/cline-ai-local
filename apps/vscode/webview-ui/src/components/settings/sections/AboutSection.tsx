import { EmptyRequest } from "@shared/proto/cline/common"
import { VSCodeLink } from "@vscode/webview-ui-toolkit/react"
import aboutArt from "@/assets/klynt-about-art-640.png"
import { PLATFORM_CONFIG } from "@/config/platform.config"
import { FileServiceClient } from "@/services/grpc-client"
import Section from "../Section"

interface AboutSectionProps {
	version: string
	extensionVariant?: "legacy" | "next"
	renderSectionHeader: (tabId: string) => JSX.Element | null
}

const VARIANT_LABELS: Record<"legacy" | "next", string> = {
	legacy: "Legacy",
	next: "Next",
}

const KLYNT_REPOSITORY_URL = "https://github.com/anton-iermolenko/klynt-ai-local"

const AboutSection = ({ version, extensionVariant, renderSectionHeader }: AboutSectionProps) => {
	return (
		<div>
			{renderSectionHeader("about")}
			<Section>
				<div className="flex px-4 flex-col gap-2">
					<h2 className="text-lg font-semibold">
						Klynt v{version}
						{extensionVariant && (
							<span className="ml-2 text-sm font-normal text-description">
								({VARIANT_LABELS[extensionVariant]})
							</span>
						)}
					</h2>
					<div className="flex justify-center my-2">
						<img src={aboutArt} alt="Klynt artwork" className="max-w-[280px] rounded-lg" />
					</div>
					<p>
						Klynt is a local-first coding agent for your terminal and VS Code. Connect the model provider you
						already run — local or remote — and Klynt plans, edits, runs commands and tracks changes without an
						account or sign-in step.
					</p>

					<h3 className="text-md font-semibold">Project</h3>
					<p>
						<VSCodeLink href={KLYNT_REPOSITORY_URL}>{KLYNT_REPOSITORY_URL}</VSCodeLink>
					</p>

					<h3 className="text-md font-semibold">Credits</h3>
					<p>
						Klynt is based on Cline, originally created by Cline Bot Inc. and contributors. Cline remains available
						under its original license.
					</p>

					{PLATFORM_CONFIG.supportsThirdPartyNotices && (
						<p>
							<VSCodeLink
								href="#"
								onClick={(e) => {
									e.preventDefault()
									FileServiceClient.openThirdPartyNotices(EmptyRequest.create()).catch(console.error)
								}}>
								Third-Party Notices
							</VSCodeLink>
						</p>
					)}
				</div>
			</Section>
		</div>
	)
}

export default AboutSection
