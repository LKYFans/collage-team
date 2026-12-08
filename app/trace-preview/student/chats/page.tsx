import { PreviewChats } from "../StudentPreview";
import { previewState } from "../state";

export default async function StudentChatsPreview({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[]; state?: string | string[] }>;
}) {
  const { chat, state } = await searchParams;
  return <PreviewChats chatId={typeof chat === "string" ? chat : null} state={previewState(state)} />;
}
