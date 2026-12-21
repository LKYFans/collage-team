// File types a browser runs as a document, which this app will not keep.
//
// Storage objects are served from the Supabase project's own origin. An .html
// page or an .svg carrying a script is therefore a page executing on that
// origin the moment anybody opens the link — and the app hands those links to
// a team's members, to course staff, and to whoever grades a hand-in. A bucket
// limited to images or to PDFs made this impossible by accident; the team drive
// (0035) and the Assignment hand-in (0070) take any file, so it is refused on
// purpose instead, here and in the database.
//
// Everything else a class actually hands round is unaffected: PDFs, images,
// data, documents, archives, and anything with no registered type at all.
//
// The database holds the same list as executable_document() in
// supabase/migrations/0070_file_uploads.sql. Change the two together.

const EXECUTABLE_TYPE =
  /^\s*(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml)\s*(;.*)?$/i;
const EXECUTABLE_EXT = /\.(html?|xhtml|shtml|svgz?|mht|mhtml|xml)$/i;

/** Would a browser run this as a page, judged by its name or its declared type? */
export function isExecutableDocument(file: { name: string; type?: string | null }): boolean {
  return EXECUTABLE_TYPE.test(file.type ?? "") || EXECUTABLE_EXT.test(file.name);
}
