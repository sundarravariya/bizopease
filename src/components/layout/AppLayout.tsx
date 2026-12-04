import { Outlet, useLocation } from 'react-router-dom';
import TopBar from './TopBar';
import WorkHoursGate from '../WorkHoursGate';
import AppUpdateBanner from '../AppUpdateBanner';
import MobileTabBar from './MobileTabBar';

// Shell: top bar (areas on desktop, search, theme, account) + page + phone tab bar.
// Phone-style screens (money manager, tasks) run edge to edge without the page padding.
const BARE_ROUTES = ['/settlements/studio', '/settlements/expenses', '/tasks', '/biz/money', '/biz/expenses'];

export default function AppLayout() {
  const { pathname } = useLocation();
  const bare = BARE_ROUTES.some(r => pathname.endsWith(r) || pathname.includes(r + '/'));

  return (
    <WorkHoursGate>
      <div className="min-h-screen flex flex-col" style={{ background: 'var(--page)', color: 'var(--ink)' }}>
        <TopBar />
        <AppUpdateBanner />
        <main className="flex-1 relative">
          <div className={bare ? 'pb-24 lg:pb-0' : 'px-4 md:px-6 pt-5 md:pt-6 pb-28 lg:pb-10 max-w-[1600px] mx-auto'}>
            <Outlet />
          </div>
        </main>
        <MobileTabBar />
      </div>
    </WorkHoursGate>
  );
}
