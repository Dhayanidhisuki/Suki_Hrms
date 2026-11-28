/**
 * Pluto's tutorials for building an online course (Learning → Online Courses →
 * Courses). Three tours on the same On/Off switch:
 *   - the page:          where to start, and the order of the whole job
 *   - the New course form: every box, and what "More options" holds
 *   - the course builder: lessons, video watch %, tests, final test, publish, assign
 * Targets are `data-tour` markers in src/app/learning/courses/page.tsx (and
 * FormModal's `data-field`); a step whose element is not on screen is skipped.
 */

import type { TourStep } from '@/components/tour/PageTour';

const field = (name: string) => `[data-field="${name}"]`;

export const COURSES_TOUR_ID = 'learning.courses';

export const COURSES_PAGE_TOUR: TourStep[] = [
  {
    emoji: '👋',
    title: 'Hi, I’m Pluto!',
    body: <>Let me show you how to build an <b>online course</b> — videos, tests after each video, and a final test. You can turn me off for this page at any time.</>,
  },
  {
    emoji: '📋',
    title: 'Questions first',
    body: (
      <>
        If your lessons have tests, upload the questions before you build the course: <b>Masters → Learning → Assessment Setup →
        Question Bank</b>. Make one group per lesson test (and one for the final test), then <b>Upload sheet</b>.
      </>
    ),
  },
  {
    target: 'add-course',
    emoji: '➕',
    title: 'Create the course',
    body: <>Start here. You only need a <b>title</b> — everything else can wait.</>,
  },
  {
    target: 'course-list',
    emoji: '📚',
    title: 'Your courses',
    body: <>Click a course to open it and add lessons. When it is ready, <b>Publish</b> it and <b>Assign</b> it to people or a department with a due date.</>,
  },
  {
    emoji: '🎉',
    title: 'That’s it',
    body: <>Employees see assigned courses under <b>Services → Learning</b>. You check their test results under <b>Approvals → Learning → Test Review</b>.</>,
  },
];

export const COURSES_FORM_TOUR: TourStep[] = [
  {
    emoji: '📝',
    title: 'Let’s fill this in together',
    body: <>Only the <b>title</b> is a must. You can change all of this later.</>,
  },
  { selector: field('title'), emoji: '🏷️', title: 'Course title', body: <>What employees see on the course card, e.g. <b>Fire safety basics</b>.</> },
  { selector: field('category'), emoji: '🗂️', title: 'Category', body: <>Groups courses and picks the cover picture — e.g. Safety, Quality, Technical.</> },
  { selector: field('estimatedMinutes'), emoji: '⏱️', title: 'Length', body: <>Roughly how long the whole course takes. It counts toward the employee’s learning hours.</> },
  { selector: field('isMandatory'), emoji: '📌', title: 'Mandatory', body: <>Tick it for courses everyone must finish — they show a <b>Mandatory</b> tag.</> },
  { selector: field('description'), emoji: '💬', title: 'What they will learn', body: <>One or two lines shown on the course card.</> },
  {
    selector: field('moreOptions'),
    emoji: '⚙️',
    title: 'More options',
    body: <>Only when you need them: your own <b>course code</b>, a <b>certificate</b>, or <b>repeat every</b> few months. The <b>skill</b> and its level step (from → to) are in the main form above.</>,
  },
];

export const COURSES_EDITOR_TOUR: TourStep[] = [
  {
    emoji: '🧱',
    title: 'Now add the lessons',
    body: <>Lessons open <b>in order</b> — an employee finishes one before the next unlocks. Use the arrows to reorder.</>,
  },
  { target: 'add-module', emoji: '➕', title: 'Add a lesson', body: <>Each click adds one lesson at the end.</> },
  {
    target: 'module-type',
    emoji: '🎬',
    title: 'Pick the lesson type',
    body: <><b>Video</b> for a YouTube or video-file link, <b>Document / Link / Text</b> for reading, <b>Test</b> for questions on their own, and <b>Final test</b> as the very last lesson.</>,
  },
  {
    target: 'module-url',
    emoji: '🔗',
    title: 'Video link and watch %',
    body: <>Paste the link (YouTube Shorts and live links work too). <b>Watch required %</b> is how much must really be played — skipping ahead does not count.</>,
  },
  {
    target: 'module-test',
    emoji: '❓',
    title: 'Test after the video',
    body: <>Pick the <b>question group</b> you uploaded. The questions open once the video is watched. Pass mark, attempts and time limit follow <b>Online Course Settings</b> unless you change them here.</>,
  },
  { target: 'course-repeat', emoji: '🔁', title: 'Repeating course', body: <>For refreshers: the course opens again this many months after the employee completes it.</> },
  {
    target: 'publish',
    emoji: '🚀',
    title: 'Save, publish, assign',
    body: <><b>Save</b> any time. <b>Save &amp; publish</b> makes it live; then <b>Assign…</b> it to employees or a department with a due date.</>,
  },
];
