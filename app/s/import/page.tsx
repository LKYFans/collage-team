import { redirect } from "next/navigation";

// Collage Capture's "Review" button opens <Collage address>/s/import?from=capture
// (the address collage-trace uses). Here that is the student's Add chats
// screen, which opens the chats the extension found waiting.
export default function CaptureReview() {
  redirect("/ck?s=addChats&from=capture");
}
