import { watchPageErrors } from '@/lib/errorReports/browser';

// Next.js runs this before the page comes to life, so an error while it starts is seen too.
watchPageErrors();
