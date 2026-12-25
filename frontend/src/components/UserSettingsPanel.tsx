import { useAuth } from '../context/AuthContext';
import ReportPanel from '../features/research/report/ReportPanel';
import { reportModesEnabled } from '../lib/flags';
import ChangePassword from './ChangePassword';
import DisplaySettings from './DisplaySettings';
import Breadcrumb from './nav/Breadcrumb';
import SettingRow, { SettingButton } from './SettingRow';
import { CopyButton } from './ui';

/** Settings, on one page: how results look, and the account. */
export default function UserSettingsPanel() {
  const { user, signOut } = useAuth();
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
        </div>
      </div>
    </div>
  );
}
