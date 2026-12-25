import { useAuth } from '../context/AuthContext';
import ResearchHistory from '../features/research/ResearchHistory';
import ReportPanel from '../features/research/report/ReportPanel';
import { reportModesEnabled } from '../lib/flags';
import { usePanel } from '../lib/usePanel';
import ChangePassword from './ChangePassword';
import DisplaySettings from './DisplaySettings';
import Breadcrumb from './nav/Breadcrumb';
import SettingRow, { SettingButton } from './SettingRow';
import StartFresh from './StartFresh';
import { CopyButton, Drawer } from './ui';

/** Settings, on one page: how results look, the account, and what the user has made. */
export default function UserSettingsPanel() {
  const { user, signOut } = useAuth();
  const history = usePanel('history');
  const display = reportModesEnabled();

  return (
    <div className="@container w-full px-6 flex flex-col gap-3">
      <Breadcrumb current="Settings" />
      <h1 className="sr-only">Settings</h1>
      <div className={`grid gap-3 items-start ${display ? '@4xl:grid-cols-[minmax(0,1fr)_27.5rem]' : 'max-w-xl'}`}>
        {display && <DisplaySettings />}
        <div className="flex flex-col gap-3 min-w-0">
          <ReportPanel title="Account" bodyClassName="">
            <SettingRow
              title={user?.email ?? 'Signed out'}
              description={user?.email_verified ? 'Email verified' : 'Email not verified yet'}
            />
            <ChangePassword />
            <SettingRow title="Sign out" description="On this device only.">
              <SettingButton onClick={() => void signOut()}>
                <span aria-hidden="true" className="material-symbols-outlined text-[16px] leading-none">
                  logout
                </span>
                Sign out
              </SettingButton>
            </SettingRow>
            <SettingRow title="Account ID" description={<span className="font-label break-all">{user?.id}</span>}>
              {user && <CopyButton value={user.id} label="Copy account ID" />}
            </SettingRow>
          </ReportPanel>
          <ReportPanel title="Your work" bodyClassName="">
            <SettingRow title="Research history" description="Every run you have made, newest first.">
              <SettingButton aria-label="Open research history" onClick={history.show}>
                Open
              </SettingButton>
            </SettingRow>
            <SettingRow
              title="Start fresh in this tab"
              description="Forgets the open run, your list filters and the Workbench draft. Your research history is kept."
            >
              <StartFresh />
            </SettingRow>
          </ReportPanel>
        </div>
      </div>
      <Drawer open={history.open} onClose={history.close} title="Research History">
        <ResearchHistory onClose={history.close} />
      </Drawer>
    </div>
  );
}
