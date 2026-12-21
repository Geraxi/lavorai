import { AdminAssistant, AssistantOrb } from "@/components/admin-assistant";

// TEMP preview page for reviewing the assistant orb look. DELETE after review.
export default function OrbPreviewPage() {
  return (
    <main
      style={{
        position: "fixed",
        inset: 0,
        background:
          "radial-gradient(72% 60% at 50% 42%, #0a1c17 0%, #04100c 55%, #02060e 100%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 30,
      }}
    >
      {/* Large showcase of the same orb (animated) for close review */}
      <AssistantOrb style={{ position: "relative", width: 220, height: 220 }} />
      <p style={{ color: "rgba(226,233,243,0.55)", fontSize: 13, margin: 0 }}>
        Assistant orb — live preview. The real-size control sits bottom-right.
      </p>
      {/* Real component (injects the styles + renders the bottom-right orb) */}
      <AdminAssistant />
    </main>
  );
}
