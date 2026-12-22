import { parseCalendar } from "../../proposals/ical-parser-v4-candidate/parser.ts";

function calendar(events: string) {
  return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + events + "\r\nEND:VCALENDAR";
}

function assertArrayEquals(actual: string[], expected: string[]) {
  const actualJson = JSON.stringify(actual);
  const expectedJson = JSON.stringify(expected);
  if (actualJson !== expectedJson) {
    throw new Error("Array mismatch.\nExpected: " + expectedJson + "\nActual:   " + actualJson);
  }
}

Deno.test("TZID daily recurrence keeps local calendar dates across DST boundary", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:tzid-dst-1
DTSTART;TZID=America/New_York:20270313T090000
DTEND;TZID=America/New_York:20270314T100000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:TZID DST test
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-13", "2027-03-14", "2027-03-15"]);
});

Deno.test("EXDATE with TZID excludes only its local recurrence date", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:tzid-exdate-1
DTSTART;TZID=America/New_York:20270313T090000
DTEND;TZID=America/New_York:20270314T100000
RRULE:FREQ=DAILY;COUNT=3
EXDATE;TZID=America/New_York:20270314T090000
SUMMARY:EXDATE TZID
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-13", "2027-03-15"]);
});

Deno.test("RECURRENCE-ID RANGE=THISANDFUTURE shifts this and later occurrences", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:range-future-1
DTSTART;TZID=America/New_York:20270310T090000
DTEND;TZID=America/New_York:20270311T100000
RRULE:FREQ=DAILY;COUNT=4
SUMMARY:Series
END:VEVENT
BEGIN:VEVENT
UID:range-future-1
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270312T110000
DTEND;TZID=America/New_York:20270313T120000
SUMMARY:Moved forward
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-10", "2027-03-12", "2027-03-13", "2027-03-14"]);
});

Deno.test("override is applied even when it appears before the master event", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:override-order-1
RECURRENCE-ID;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270312T110000
DTEND;TZID=America/New_York:20270313T120000
SUMMARY:Moved
END:VEVENT
BEGIN:VEVENT
UID:override-order-1
DTSTART;TZID=America/New_York:20270310T090000
DTEND;TZID=America/New_York:20270311T100000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Series
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-10", "2027-03-12", "2027-03-12"]);
});

Deno.test("orphan RECURRENCE-ID does not create a standalone booking", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:orphan-override-1
RECURRENCE-ID;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270312T110000
DTEND;TZID=America/New_York:20270313T120000
SUMMARY:Orphan override
END:VEVENT`);
  assertArrayEquals(parseCalendar(ics).map(x => x.start), []);
});


Deno.test("single RECURRENCE-ID cancellation marks only the targeted occurrence", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:cancel-one-1
DTSTART;TZID=America/New_York:20270310T090000
DTEND;TZID=America/New_York:20270311T100000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Series
END:VEVENT
BEGIN:VEVENT
UID:cancel-one-1
RECURRENCE-ID;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270311T090000
DTEND;TZID=America/New_York:20270312T100000
STATUS:CANCELLED
SUMMARY:Cancelled instance
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.cancelled ? "cancelled" : "active"), ["active", "cancelled", "active"]);
});

Deno.test("THISANDFUTURE carries the override duration to later instances", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:range-duration-1
DTSTART;TZID=America/New_York:20270310T090000
DTEND;TZID=America/New_York:20270311T100000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Series
END:VEVENT
BEGIN:VEVENT
UID:range-duration-1
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270312T110000
DTEND;TZID=America/New_York:20270315T120000
SUMMARY:Longer stay
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start + "/" + x.end), [
    "2027-03-10/2027-03-11",
    "2027-03-12/2027-03-15",
    "2027-03-13/2027-03-16"
  ]);
});

Deno.test("later THISANDFUTURE override supersedes an earlier range shift", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:multiple-ranges-1
DTSTART;TZID=America/New_York:20270310T090000
DTEND;TZID=America/New_York:20270311T100000
RRULE:FREQ=DAILY;COUNT=5
SUMMARY:Series
END:VEVENT
BEGIN:VEVENT
UID:multiple-ranges-1
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20270311T090000
DTSTART;TZID=America/New_York:20270312T110000
DTEND;TZID=America/New_York:20270313T120000
SUMMARY:First move
END:VEVENT
BEGIN:VEVENT
UID:multiple-ranges-1
RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20270313T090000
DTSTART;TZID=America/New_York:20270315T110000
DTEND;TZID=America/New_York:20270316T120000
SUMMARY:Second move
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), [
    "2027-03-10",
    "2027-03-12",
    "2027-03-13",
    "2027-03-15",
    "2027-03-16"
  ]);
});


Deno.test("daily recurrence includes today's occurrence after midnight has passed", () => {
  const today = new Date();
  const startKey = today.toISOString().slice(0, 10).replace(/-/g, "");
  const tomorrow = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1));
  const endKey = tomorrow.toISOString().slice(0, 10).replace(/-/g, "");
  const ics = calendar(`BEGIN:VEVENT
UID:today-midnight-1
DTSTART:${startKey}T000000Z
DTEND:${endKey}T000000Z
RRULE:FREQ=DAILY;COUNT=2
SUMMARY:Today check-in
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), [today.toISOString().slice(0, 10), tomorrow.toISOString().slice(0, 10)]);
});


Deno.test("multiple EXDATE values exclude only their matching recurrence dates", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:exdate-multiple-1
DTSTART;VALUE=DATE:20270310
DTEND;VALUE=DATE:20270311
RRULE:FREQ=DAILY;COUNT=5
EXDATE;VALUE=DATE:20270311,20270313
SUMMARY:Multiple exclusions
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-10", "2027-03-12", "2027-03-14"]);
});

Deno.test("TZID daily recurrence preserves local dates across spring DST transition", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:tzid-spring-edge-1
DTSTART;TZID=America/New_York:20270313T233000
DTEND;TZID=America/New_York:20270314T233000
RRULE:FREQ=DAILY;COUNT=3
SUMMARY:Late local check-in
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-13", "2027-03-14", "2027-03-15"]);
});

Deno.test("RDATE adds an explicit recurrence date alongside RRULE instances", () => {
  const ics = calendar(`BEGIN:VEVENT
UID:rdate-explicit-1
DTSTART;VALUE=DATE:20270310
DTEND;VALUE=DATE:20270311
RRULE:FREQ=DAILY;COUNT=2
RDATE;VALUE=DATE:20270315
SUMMARY:Rule plus explicit date
END:VEVENT`);
  const result = parseCalendar(ics);
  assertArrayEquals(result.map(x => x.start), ["2027-03-10", "2027-03-11", "2027-03-15"]);
});
