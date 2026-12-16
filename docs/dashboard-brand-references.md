# LavorAI dashboard visual references

The landing page supplies the existing navy and mint palette, Instrument Serif display face, and sans-serif interface. This prototype changes presentation, not data, actions, routing, authentication, or the public landing page.

- [shadcn/ui Dashboard](https://ui.shadcn.com/blocks/dashboard) informs the top metrics row and the paired chart and activity panels.
- [Dashral Stats cards on 21st.dev](https://21st.dev/@hasral/components/dashral-stats-cards) (upstream [MIT](https://github.com/hasral/dashral/blob/main/LICENSE)) informs the horizontal label/icon row and prominent metric. The implementation uses LavorAI's existing data, labels, links, and SVG sparklines rather than sample data, counters, or a new period switch.
- [Origin UI Popover on 21st.dev](https://21st.dev/@originui/components/popover) (MIT) informs the compact share overlay surface. LavorAI retains the existing positioning, keyboard behavior, and actions.
- [Inspicado Sites](https://inspicado.com/sites) and [Motion Sites' Shadow Hover Effect](https://motionsites.org/prompts/shadow-hover-effect) inform restraint and a quiet focus/hover treatment that doesn't move the cards. Reduced motion is respected.

The submitted KPI reference adds a soft lower glow, a horizontal reading layout and the plotted line as part of the background. Dashboard, Candidature, Analytics and admin KPI surfaces use the same `PeakKpiCard`. Existing periods, hover details, values and links are retained; cards without usable series do not draw a line.

No new UI or animation dependency is required.
