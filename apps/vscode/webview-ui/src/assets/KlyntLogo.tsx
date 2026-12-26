import type { SVGProps } from "react"

const KlyntLogo = (props: SVGProps<SVGSVGElement>) => (
	<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" {...props}>
		<title>Klynt</title>
		<path
			d="M2 2H8V7.077L12.923 2.154H22L12.154 12L22 21.846H12.923L8 16.923V22H2Z"
			fill="currentColor"
		/>
		<path
			d="M13.692 7.308Q14.385 11.308 18.385 12Q14.385 12.692 13.692 16.692Q13 12.692 9 12Q13 11.308 13.692 7.308Z"
			fill="currentColor"
		/>
	</svg>
)

export default KlyntLogo
