import { PreviewImport } from "../StudentPreview";
import { previewState } from "../state";

export default async function StudentImportPreview({ searchParams }: { searchParams: Promise<{ state?: string | string[] }> }) {
  const { state } = await searchParams;
  return <PreviewImport state={previewState(state)} />;
}
