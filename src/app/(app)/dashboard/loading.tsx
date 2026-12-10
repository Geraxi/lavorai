import { AppTopbar } from "@/components/design/topbar";
import "./dashboard.css";

/** Keep the same grid during navigation; skeletons have no metric values. */
export default function DashboardLoading() {
  return (
    <>
      <AppTopbar title="Dashboard" />
      <div className="dash" aria-busy="true" aria-label="Dashboard">
        <div className="dash-kpis" aria-hidden>
          {[0, 1, 2, 3, 4].map((index) => (
            <div className="dash-stat dash-placeholder" key={index}>
              <span className="dash-placeholder-line" />
              <span className="dash-placeholder-line dash-placeholder-number" />
              <span className="dash-placeholder-line dash-placeholder-detail" />
            </div>
          ))}
        </div>
        <div className="dash-command" aria-hidden>
          {[0, 1].map((panel) => (
            <div className="pm-card dash-command-next dash-placeholder-command" key={panel}>
              <span className="dash-placeholder-line" />
            </div>
          ))}
        </div>
        <div className="dash-grid" aria-hidden>
          <div className="dash-column">
            {[0, 1].map((panel) => (
              <div className="pm-card dash-panel dash-placeholder" key={panel}>
                <span className="dash-placeholder-line" />
                <span className="dash-placeholder-block" />
              </div>
            ))}
          </div>
          <div className="pm-card dash-panel dash-placeholder">
            <span className="dash-placeholder-line" />
            <span className="dash-placeholder-block" />
          </div>
        </div>
      </div>
    </>
  );
}
