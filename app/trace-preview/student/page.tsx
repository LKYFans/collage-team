import { PreviewProgress } from "./StudentPreview";
import { previewState } from "./state";

export default async function StudentProgressPreview({ searchParams }: { searchParams: Promise<{ state?: string | string[] }> }) {
  const { state } = await searchParams;
  return <PreviewProgress state={previewState(state)} />;
}
