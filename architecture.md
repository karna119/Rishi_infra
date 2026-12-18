# Architecture & Design

## Chosen style: Editorial operations desk
A warm, editorial CRM that combines property-market confidence with a focused sales operations workspace.

### Design movement
Editorial dashboard design with quiet luxury real-estate cues: paper-like surfaces, ink typography, and a restrained vermilion accent.

### Core principles
- Make the next sales action impossible to miss.
- Use hierarchy and whitespace instead of dense card grids.
- Treat locality and budget as first-class decision data.
- Keep interactions direct: filters, stage changes, and adding a lead are one click away.

### Color philosophy
Bone and ink form a calm desk-like canvas; deep forest signals trust and property expertise; vermilion marks urgency and action; pale sage indicates healthy progress.

### Layout paradigm
A persistent left rail anchors the workspace while the main content uses a wide editorial column: headline metrics, a horizontal pipeline, then a split between lead operations and local market context.

### Signature elements
- A vermilion vertical accent line for high-intent rows and active navigation.
- Compact locality chips with monospaced counts.
- Rounded rectangular KPI blocks that feel like clipped market notes.

### Interaction philosophy
Controls should answer “what next?” rather than expose configuration. Tabs, filters, and drawers are immediate and reversible. New lead capture opens a focused form panel without navigating away.

### Animation
Use subtle 150–220ms fades and slide-ins only for drawers, filter changes, and toast confirmations. Avoid decorative motion.

### Typography system
Use a serif display face for page headings and a clean sans-serif for operational UI. Headings should feel like a property brief; labels and data should remain crisp and compact.

### Brand essence
The Hyderabad sales desk for turning property enquiries into site visits and signed deals. Personality: assured, local, decisive.

### Brand voice
Headlines are concise and useful. CTAs are active and specific.
- “Turn today’s enquiries into tomorrow’s visits.”
- “Log the next action before you leave the lead.”

### Wordmark & logo
A simple “H” monogram built from two offset property-plan lines, paired with the name Hyderabad Realty Leads.

### Signature brand color
Vermilion #E4512A.

## Implementation
- React + TypeScript + Tailwind in the supplied web-db-user template.
- Current review milestone uses a client-side demo data layer for instant interaction.
- Server + MySQL/Drizzle resources are enabled for the next persistence milestone.
- Routes are documented in `public/manus-routes.json`.
