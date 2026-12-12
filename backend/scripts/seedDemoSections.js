/**
 * OPTIONAL demo data for the Smart Course Planner.
 * The supplied dataset has no class timetable, so the planner has nothing to check clashes against.
 * This script adds two clearly-labelled demo sections (isDemoData: true) per semester-6 course so the
 * planner's clash detection and alternative-section suggestions can be demonstrated.
 * It does not change any competition data. Remove with: npm run seed:demo-sections -- --remove
 */
import { connectDB, disconnectDB } from '../config/db.js';
import { Course, CourseSection } from '../models/index.js';

// Deliberate overlaps: CSC361-A and CSC362-A share Mon 09:00, so the planner can show a clash + alternative.
const PLAN = {
  CSC361: [['A', [['Mon', '09:00', '10:30'], ['Wed', '09:00', '10:30']]], ['B', [['Tue', '11:00', '12:30'], ['Thu', '11:00', '12:30']]]],
  CSC362: [['A', [['Mon', '09:30', '11:00'], ['Wed', '09:30', '11:00']]], ['B', [['Tue', '14:00', '15:30'], ['Thu', '14:00', '15:30']]]],
  CSC363: [['A', [['Mon', '11:00', '12:30'], ['Wed', '11:00', '12:30']]], ['B', [['Fri', '09:00', '12:00']]]],
  CSC364: [['A', [['Tue', '09:00', '10:30'], ['Thu', '09:00', '10:30']]], ['B', [['Mon', '14:00', '15:30'], ['Wed', '14:00', '15:30']]]],
  CSC365: [['A', [['Tue', '11:00', '12:30'], ['Thu', '11:00', '12:30']]], ['B', [['Mon', '16:00', '17:30'], ['Wed', '16:00', '17:30']]]],
  CSC366: [['A', [['Fri', '14:00', '17:00']]], ['B', [['Sat', '09:00', '12:00']]]],
  CSC367: [['A', [['Thu', '15:00', '17:00']]], ['B', [['Tue', '15:00', '17:00']]]]
};

async function main() {
  await connectDB();
  if (process.argv.includes('--remove')) {
    const r = await CourseSection.deleteMany({ isDemoData: true });
    console.log(`Removed ${r.deletedCount} demo sections`);
  } else {
    let n = 0;
    for (const [code, sections] of Object.entries(PLAN)) {
      const course = await Course.findOne({ code }).lean();
      if (!course) continue;
      for (const [name, meetings] of sections) {
        await CourseSection.updateOne(
          { course: course._id, name },
          { $set: { meetings: meetings.map(([day, start, end]) => ({ day, start, end, room: '' })), isDemoData: true } },
          { upsert: true }
        );
        n += 1;
      }
    }
    console.log(`Upserted ${n} demo sections (isDemoData: true)`);
  }
  await disconnectDB();
}

main().catch(async (e) => {
  console.error(e.message);
  await disconnectDB().catch(() => {});
  process.exit(1);
});
