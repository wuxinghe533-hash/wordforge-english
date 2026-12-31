CREATE TABLE exams (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  level text DEFAULT '' NOT NULL,
  title text DEFAULT '' NOT NULL,
  paper text DEFAULT '{}' NOT NULL,
  result text DEFAULT '' NOT NULL,
  score integer DEFAULT -1 NOT NULL,
  created_at integer NOT NULL
);
