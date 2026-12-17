// What the admin page reads and writes. Everything goes through 0069's and
// 0067/0068's functions, which check the caller is a platform admin; the page
// has no wider read on any class's own tables, and asks for none.

import { requireSupabase } from "@/lib/supabaseClient";
import type { BucketId } from "@/buckets/types";
import type { RuleId } from "@/classRules/types";
import type { AdminClass, ChangeRow, StaffRow } from "./model";

const db = () => requireSupabase();

/** A database error as a sentence: the functions' own messages are written for people. */
function fail(error: { message: string }): never {
  throw new Error(error.message);
}

/**
 * Whether the signed-in account is a platform admin. False on any error,
 * a database before 0067 included: the page then says it isn't for them.
 */
export async function amPlatformAdmin(): Promise<boolean> {
  try {
    const { data, error } = await db().rpc("is_platform_admin");
    return !error && data === true;
  } catch {
    return false;
  }
}

export async function listClasses(): Promise<AdminClass[]> {
  const { data, error } = await db().rpc("admin_classes");
  if (error) fail(error);
  return (data ?? []) as AdminClass[];
}

export interface NewClass {
  name: string;
  term: string;
  code: string;
  instructorEmail: string;
  buckets: BucketId[];
  rules: RuleId[];
}

/** Makes the class, ready, and returns its id. */
export async function createClass(c: NewClass): Promise<string> {
  const { data, error } = await db().rpc("admin_create_course", {
    p_name: c.name,
    p_term: c.term,
    p_code: c.code,
    p_instructor_email: c.instructorEmail,
    p_buckets: c.buckets,
    p_rules: c.rules,
  });
  if (error) fail(error);
  return data as string;
}

export async function classStaff(courseId: string): Promise<StaffRow[]> {
  const { data, error } = await db().rpc("admin_class_staff", { cid: courseId });
  if (error) fail(error);
  return (data ?? []) as StaffRow[];
}

export async function classChanges(courseId: string): Promise<ChangeRow[]> {
  const { data, error } = await db().rpc("admin_class_changes", { cid: courseId });
  if (error) fail(error);
  return (data ?? []) as ChangeRow[];
}

/** Switches a bucket in one class. Nothing is deleted either way (0067). */
export async function setBucket(courseId: string, bucket: BucketId, on: boolean): Promise<void> {
  const { error } = await db().rpc("set_course_bucket", { cid: courseId, bid: bucket, turn_on: on });
  if (error) fail(error);
}

/** Switches a class rule in one class (0068). */
export async function setRule(courseId: string, rule: RuleId, on: boolean): Promise<void> {
  const { error } = await db().rpc("set_course_rule", { cid: courseId, rid: rule, turn_on: on });
  if (error) fail(error);
}

export interface AdminRow {
  user_id: string;
  email: string | null;
  added_at: string;
}

export async function listAdmins(): Promise<AdminRow[]> {
  const { data, error } = await db().rpc("admin_list_admins");
  if (error) fail(error);
  return (data ?? []) as AdminRow[];
}

export async function addAdmin(email: string): Promise<void> {
  const { error } = await db().rpc("admin_add_admin", { p_email: email });
  if (error) fail(error);
}

export async function removeAdmin(userId: string): Promise<void> {
  const { error } = await db().rpc("admin_remove_admin", { p_user: userId });
  if (error) fail(error);
}

export interface AiSettings {
  enabled: boolean;
  entries: string[];
}

/** The AI helper's switch and list, which only admins can read (0069). */
export async function aiSettings(): Promise<AiSettings> {
  const [settings, list] = await Promise.all([
    db().from("platform_settings").select("ai_enabled").limit(1),
    db().from("ai_allowed").select("entry").order("entry"),
  ]);
  if (settings.error) fail(settings.error);
  if (list.error) fail(list.error);
  const row = (settings.data ?? [])[0] as { ai_enabled: boolean } | undefined;
  return {
    enabled: row?.ai_enabled ?? true,
    entries: ((list.data ?? []) as { entry: string }[]).map((r) => r.entry),
  };
}

export async function setAi(on: boolean): Promise<void> {
  const { error } = await db().rpc("admin_set_ai", { turn_on: on });
  if (error) fail(error);
}

export async function allowAi(entry: string): Promise<void> {
  const { error } = await db().rpc("admin_allow_ai", { p_entry: entry });
  if (error) fail(error);
}

export async function disallowAi(entry: string): Promise<void> {
  const { error } = await db().rpc("admin_disallow_ai", { p_entry: entry });
  if (error) fail(error);
}
