CREATE TABLE IF NOT EXISTS edu_group (
  id TEXT PRIMARY KEY, label TEXT NOT NULL, normalized TEXT UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS edu_staff (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  digest TEXT NOT NULL, group_id TEXT REFERENCES edu_group(id),
  kind TEXT NOT NULL CHECK(kind IN ('principal','teacher')),
  CHECK ((kind='principal') = (group_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS edu_one_head ON edu_staff(kind) WHERE kind='principal';
CREATE TABLE IF NOT EXISTS edu_session (
  token TEXT PRIMARY KEY, staff TEXT NOT NULL REFERENCES edu_staff(id) ON DELETE CASCADE,
  expires BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS edu_student (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, roll INTEGER NOT NULL CHECK(roll>0),
  group_id TEXT NOT NULL REFERENCES edu_group(id), enrolled_by TEXT NOT NULL REFERENCES edu_staff(id),
  UNIQUE(group_id,roll)
);
CREATE TABLE IF NOT EXISTS edu_attendance (
  student TEXT NOT NULL REFERENCES edu_student(id), day DATE NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('Present','Absent')),
  teacher TEXT NOT NULL REFERENCES edu_staff(id), PRIMARY KEY(student,day)
);
CREATE TABLE IF NOT EXISTS edu_task (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES edu_group(id),
  teacher TEXT NOT NULL REFERENCES edu_staff(id), title TEXT NOT NULL,
  note TEXT NOT NULL, due DATE NOT NULL, created BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS edu_concern (
  id TEXT PRIMARY KEY, student TEXT NOT NULL REFERENCES edu_student(id),
  teacher TEXT NOT NULL REFERENCES edu_staff(id), title TEXT NOT NULL,
  note TEXT NOT NULL, day DATE NOT NULL, reply TEXT,
  resolved_by TEXT REFERENCES edu_staff(id), created BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS edu_inbox ON edu_concern(teacher,created);

-- Retain consumed request IDs so an old deployment cannot replay a reset.
CREATE TABLE IF NOT EXISTS edu_head_reset (
  request_id TEXT PRIMARY KEY,
  staff TEXT NOT NULL REFERENCES edu_staff(id),
  applied_at BIGINT NOT NULL
);
