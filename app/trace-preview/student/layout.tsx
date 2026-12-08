import type { ReactNode } from "react";
import "@/student/student.css";

// The student screens inside the student app's own frame (the .sv panel), on
// demo data. The parent layout 404s unless NEXT_PUBLIC_TRACE_DEV=1.
export default function StudentPreviewLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sv">
      <main className="sv-main" style={{ paddingLeft: 12 }}>
        <div className="sv-panel">{children}</div>
      </main>
    </div>
  );
}
