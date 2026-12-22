import { parseCalendar } from "./parser.ts";

function assert(condition: unknown, message: string) { if (!condition) throw new Error(message); }
function calendar(events: string) { return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + events + "\r\nEND:VCALENDAR"; }
function event(lines: string) { return "BEGIN:VEVENT\r\n" + lines + "\r\nEND:VEVENT"; }

Deno.test("RRULE expands daily occurrences and creates stable occurrence IDs", () => {
  const ics = calendar(event("UID:rrule-1\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270112\r\nRRULE:FREQ=DAILY;COUNT=3\r\nSUMMARY:Recurring stay"));
  const rows = parseCalendar(ics);
  assert(rows.length === 3, "Expected 3 daily occurrences");
  assert(rows[0].externalId === "rrule-1::2027-01-10", "First occurrence ID mismatch");
  assert(rows[2].start === "2027-01-12", "Third occurrence date mismatch");
});

Deno.test("EXDATE excludes the matching recurrence", () => {
  const ics = calendar(event("UID:exdate-1\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270111\r\nRRULE:FREQ=DAILY;COUNT=3\r\nEXDATE;VALUE=DATE:20270111"));
  const rows = parseCalendar(ics);
  assert(rows.length === 2, "Expected excluded date to be omitted");
  assert(!rows.some(x => x.start === "2027-01-11"), "EXDATE occurrence was included");
});

Deno.test("RECURRENCE-ID override replaces the original occurrence dates", () => {
  const master = event("UID:override-1\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270111\r\nRRULE:FREQ=DAILY;COUNT=2");
  const override = event("UID:override-1\r\nRECURRENCE-ID;VALUE=DATE:20270111\r\nDTSTART;VALUE=DATE:20270112\r\nDTEND;VALUE=DATE:20270114\r\nSUMMARY:Moved");
  const rows = parseCalendar(calendar(master + "\r\n" + override));
  const moved = rows.find(x => x.externalId === "override-1::2027-01-11");
  assert(!!moved, "Override occurrence missing");
  assert(moved.start === "2027-01-12" && moved.end === "2027-01-14", "Override dates were not applied");
});

Deno.test("RECURRENCE-ID cancellation marks only the targeted occurrence", () => {
  const master = event("UID:cancel-1\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270111\r\nRRULE:FREQ=DAILY;COUNT=2");
  const cancellation = event("UID:cancel-1\r\nRECURRENCE-ID;VALUE=DATE:20270111\r\nSTATUS:CANCELLED");
  const rows = parseCalendar(calendar(master + "\r\n" + cancellation));
  const cancelled = rows.find(x => x.externalId === "cancel-1::2027-01-11");
  const active = rows.find(x => x.externalId === "cancel-1::2027-01-10");
  assert(!!cancelled && cancelled.cancelled, "Target recurrence was not marked cancelled");
  assert(!!active && !active.cancelled, "Master occurrence should remain active");
});

Deno.test("folded content lines are unfolded before parsing", () => {
  const ics = calendar(event("UID:fold-1\r\nDTSTART;VALUE=DATE:20270110\r\nDTEND;VALUE=DATE:20270111\r\nSUMMARY:Folded descrip\r\n tion"));
  const rows = parseCalendar(ics);
  assert(rows.length === 1, "Folded event was not parsed");
  assert(rows[0].summary === "Folded description", "Folded line was not joined correctly");
});
