# Compaction diagrams

Edit the SVG sources and regenerate their PNG copies together. The README and technical guide display PNGs because VSIX packaging rejects SVG images in README content. SVG sources remain available for editing and vector reuse.

| Diagram | Editable source | PNG export |
| --- | --- | --- |
| Context budget | [SVG](context-budget.svg) | [2200 × 1200 PNG](context-budget.png) |
| Progressive historical compression | [SVG](progressive-historical-compression.svg) | [2200 × 1220 PNG](progressive-historical-compression.png) |
| Rediscovery | [SVG](rediscovery.svg) | [2200 × 1220 PNG](rediscovery.png) |

PNG copies are rendered at twice the SVG width with the declared Segoe UI font and its bold face available. Inspect each export for clipping and readable labels before committing both formats. The local release helper packages the raster copies; its unit tests check the README image paths and PNG signatures before a build starts.
