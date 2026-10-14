// Reporting managers reach the Performance Incentive grid from the Performance menu.
// Workforce pages are HR-only at the proxy, so this route (open to every login) serves the
// same screen; the API still limits a manager to their own direct reports.
export { default } from '@/app/workforce/benefits/performance-incentive/page';
