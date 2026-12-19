import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { useAuth, api } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { socialService } from '@/lib/api';
import { SocialFeedCard, type FeedPost } from '@/components/social/SocialFeedCard';
import { getAvatarUrl } from '@/lib/imageUrl';
import { toast } from '@/components/ui/sonner';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { useSEO } from '@/hooks/useSEO';
import {
  Activity,
  Briefcase,
  Camera,
  Eye,
  ImportCurve,
  Lock1,
  Logout,
  MessageQuestion,
  Moon,
  Notification,
  ShieldTick,
  Sms,
  UserEdit,
  Verify,
} from 'iconsax-reactjs';
import { Spinner } from '@/components/ui/spinner';
import { PwaDiagnosticsModal } from '@/components/pwa/PwaDiagnosticsModal';
import { cn } from '@/lib/utils';
import { AppSidebar } from '@/components/layout/Rail';
import { ActionScreen, ErrorLine, MenuRow, ResultView } from '@/components/booking/BookingScreen';
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';

const FIELD = 'h-[52px] text-[16px]';
const LABEL = 'block text-[13px] text-gray-500 dark:text-gray-400';
const LIST = 'flex flex-col divide-y divide-[#e5e7eb] dark:divide-[#2a2b2d]';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="pt-6">
      <h2 className="text-[13px] font-medium text-gray-500 dark:text-gray-400">{title}</h2>
      <div className={LIST}>{children}</div>
    </section>
  );
}

/** Small on/off look for a row that is itself the switch. */
function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors',
        on ? 'bg-[#9747FF]' : 'bg-gray-300 dark:bg-gray-600'
      )}
    >
      <span className={cn('block w-[22px] h-[22px] rounded-full bg-white shadow-sm transition-transform', on ? 'translate-x-[20px]' : 'translate-x-[2px]')} />
    </span>
  );
}

const errorText = (error: any, fallback: string) => error?.response?.data?.error || error?.response?.data?.message || fallback;

export function Settings() {
  const { user: currentUser, updateUser, logout } = useAuth();
  useSEO({ title: 'Settings', noindex: true });
  const [searchParams] = useSearchParams();
  // Query params can change without react-router noticing (App navigates with pushState), so track them here.
  const [locationSearch, setLocationSearch] = useState(() => window.location.search);
  useEffect(() => {
    const sync = () => setLocationSearch(window.location.search);
    window.addEventListener('app:navigate', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('app:navigate', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  const tabParam = new URLSearchParams(locationSearch).get('tab');

  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { isDark, setTheme } = useTheme();

  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isBecomeCreatorOpen, setIsBecomeCreatorOpen] = useState(false);
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);
  const [result, setResult] = useState<{ title: string; line?: string } | null>(null);

  const { openInstallFlow, isStandalone } = usePwaInstall();
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState(false);
  const isPwaDebug = searchParams.get('pwa-debug') === '1' || searchParams.has('debug');

  const [myPosts, setMyPosts] = useState<FeedPost[]>([]);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);

  const [profileForm, setProfileForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    bio: '',
    phoneNumber: '',
    localArea: '',
    state: '',
    country: '',
    skills: [] as string[],
    avatar: '',
  });
  const [skillsText, setSkillsText] = useState('');

  const [privacy, setPrivacy] = useState({
    publicProfile: true,
    showActivity: true,
    allowMessages: true,
  });

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });

  // ?tab=wallet | profile | notifications | privacy | security
  useEffect(() => {
    if (!tabParam) return;
    if (tabParam === 'wallet') {
      window.location.href = '/wallet';
    } else if (tabParam === 'profile') {
      setIsEditProfileOpen(true);
    } else if (tabParam === 'notifications') {
      setIsNotificationsOpen(true);
    } else if (tabParam === 'privacy') {
      setIsPrivacyOpen(true);
    } else if (tabParam === 'security') {
      setIsPasswordOpen(true);
    }
    // Clear the param so choosing the same account-menu entry again reopens it.
    if (tabParam !== 'wallet') {
      const next = new URLSearchParams(window.location.search);
      next.delete('tab');
      const qs = next.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
      setLocationSearch(window.location.search);
    }
  }, [tabParam]);

  useEffect(() => {
    if (isPwaDebug) setIsDiagnosticsOpen(true);
  }, [isPwaDebug]);

  // The user's own posts
  useEffect(() => {
    if (!currentUser?.id && !(currentUser as any)?._id) return;
    const uid = currentUser?.id || (currentUser as any)?._id;
    let isMounted = true;
    (async () => {
      try {
        setIsLoadingPosts(true);
        const res = await socialService.getFeed({ creatorId: uid, limit: 30 });
        if (isMounted) setMyPosts(res.data?.data?.posts || []);
      } catch {
        if (isMounted) setMyPosts([]);
      } finally {
        if (isMounted) setIsLoadingPosts(false);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, (currentUser as any)?._id]);

  const handlePostUpdated = (updatedPost: FeedPost) => {
    setMyPosts((prev) => prev.map((p) => (p._id === updatedPost._id ? updatedPost : p)));
  };

  useEffect(() => {
    const handleGlobalPostDeleted = (e: any) => {
      const deletedId = e.detail?.postId;
      if (deletedId) {
        setMyPosts((prev) => prev.filter((p) => p._id !== deletedId && (p as any).serviceId !== deletedId));
      }
    };
    window.addEventListener('postDeleted', handleGlobalPostDeleted);
    return () => window.removeEventListener('postDeleted', handleGlobalPostDeleted);
  }, []);

  const loadForm = () => {
    if (!currentUser) return;
    setProfileForm({
      firstName: currentUser.firstName || '',
      lastName: currentUser.lastName || '',
      email: currentUser.email || '',
      bio: currentUser.bio || '',
      phoneNumber: (currentUser as any).phoneNumber || '',
      localArea: currentUser.location?.localArea || '',
      state: currentUser.location?.state || '',
      country: currentUser.location?.country || '',
      skills: currentUser.skills || [],
      avatar: currentUser.avatar || '',
    });
    setSkillsText((currentUser.skills || []).join(', '));
    setPrivacy({
      publicProfile: currentUser.privacy?.publicProfile ?? true,
      showActivity: currentUser.privacy?.showActivity ?? true,
      allowMessages: currentUser.privacy?.allowMessages ?? true,
    });
  };

  useEffect(loadForm, [currentUser]);

  const closeScreen = (close: () => void) => () => {
    if (isSaving) return;
    setFormError('');
    close();
  };

  const handleSaveProfile = async () => {
    if (!profileForm.firstName.trim()) {
      setFormError('Add your first name.');
      return;
    }
    setIsSaving(true);
    setFormError('');
    try {
      const skills = skillsText.split(',').map((s) => s.trim()).filter(Boolean);
      const response = await api.put('/auth/update-profile', {
        firstName: profileForm.firstName,
        lastName: profileForm.lastName,
        bio: profileForm.bio,
        phoneNumber: profileForm.phoneNumber,
        location: {
          localArea: profileForm.localArea,
          state: profileForm.state,
          country: profileForm.country,
        },
        skills,
      });
      if (updateUser && response.data?.data?.user) updateUser(response.data.data.user);
      setIsEditProfileOpen(false);
      setResult({ title: 'Profile updated' });
    } catch (error: any) {
      setFormError(errorText(error, "We couldn't save your profile. Try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleSavePrivacy = async () => {
    setIsSaving(true);
    setFormError('');
    try {
      const response = await api.put('/auth/update-profile', { privacy });
      if (updateUser && response.data?.data?.user) updateUser(response.data.data.user);
      setIsPrivacyOpen(false);
    } catch (error: any) {
      setFormError(errorText(error, "We couldn't save this. Try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File) => {
    try {
      setIsUploading(true);
      const formData = new FormData();
      formData.append('image', file);
      const response = await api.post('/upload/image', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const imageUrl = response.data.data.url;
      await api.put('/auth/update-profile', { avatar: imageUrl });
      setProfileForm((prev) => ({ ...prev, avatar: imageUrl }));
      if (updateUser && currentUser) updateUser({ ...currentUser, avatar: imageUrl });
    } catch (error: any) {
      toast.error(errorText(error, "Couldn't upload the photo."));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleChangePassword = async () => {
    const { currentPassword, newPassword, confirmPassword } = passwordForm;
    if (!currentPassword) return setFormError('Enter your current password.');
    if (newPassword.length < 8) return setFormError('Use at least 8 characters.');
    if (!/^(?=.*[a-z])(?=.*[A-Z])/.test(newPassword)) return setFormError('Use upper and lower case letters.');
    if (newPassword !== confirmPassword) return setFormError("Passwords don't match.");

    setIsSaving(true);
    setFormError('');
    try {
      await api.put('/auth/update-password', { currentPassword, newPassword });
      setIsPasswordOpen(false);
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setResult({ title: 'Password changed' });
    } catch (error: any) {
      setFormError(errorText(error, "We couldn't change your password. Try again."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = () => {
    if (logout) logout();
    window.location.href = '/login';
  };

  const displayName =
    currentUser?.name ||
    `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() ||
    currentUser?.email?.split('@')[0] ||
    'You';

  const userEmail = currentUser?.email || '';
  const isVerifiedUser = !!currentUser?.isVerified;
  const isCreator = currentUser?.role === 'creator';
  const isAdmin = currentUser?.role === 'admin';
  const isFounderUser = Boolean((currentUser as { isFounder?: boolean } | null)?.isFounder);
  const verificationExpiresAt = currentUser?.verificationSubscription?.expiresAt;
  const shortDate = (iso?: string) =>
    iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  const verificationValue = isVerifiedUser
    ? !isFounderUser && verificationExpiresAt
      ? `Until ${shortDate(verificationExpiresAt)}`
      : 'Verified'
    : 'Not verified';

  const setField = (key: keyof typeof profileForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setProfileForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <div className="w-full">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="hidden lg:flex flex-col gap-4 lg:col-span-3 sticky top-20">
          <AppSidebar />
        </aside>

        <main className="col-span-1 lg:col-span-6 w-full max-w-xl mx-auto flex flex-col pb-16 px-1 lg:px-0">
          {/* Who you are */}
          <div className="flex flex-col items-center text-center pt-4">
            <div className="relative">
              <span className="w-[88px] h-[88px] rounded-full overflow-hidden bg-gray-200/70 dark:bg-gray-800 flex items-center justify-center">
                {currentUser?.avatar ? (
                  <img src={getAvatarUrl(currentUser.avatar)} alt="" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[30px] font-semibold text-gray-600 dark:text-gray-300">{displayName[0]?.toUpperCase()}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                aria-label="Change photo"
                className="absolute -bottom-1 -right-1 w-[36px] h-[36px] rounded-full bg-[#9747FF] text-white flex items-center justify-center border-[3px] border-gray-50 dark:border-[#121212] hover:bg-[#8534f0] cursor-pointer disabled:opacity-60"
              >
                {isUploading ? <Spinner size="xs" variant="white" /> : <Camera size={16} color="currentColor" variant="Linear" />}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleAvatarUpload(file);
                }}
              />
            </div>
            <h1 className="mt-4 text-[22px] font-semibold text-[#111827] dark:text-gray-50 flex items-center justify-center gap-1.5 leading-tight">
              <span>{displayName}</span>
              {isVerifiedUser && <VerifiedBadge className="w-5 h-5 inline-block" expiresAt={verificationExpiresAt} />}
            </h1>
            <p className="mt-1 text-[14px] text-gray-500 dark:text-gray-400 break-all">{userEmail}</p>
            <button
              type="button"
              onClick={() => setIsEditProfileOpen(true)}
              className="mt-4 h-[40px] px-5 rounded-full border border-[#d5d8dd] dark:border-[#2f3032] text-[15px] font-medium text-[#111827] dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/[0.04] cursor-pointer"
              data-testid="edit-profile"
            >
              Edit profile
            </button>
          </div>

          <Section title="Account">
            <MenuRow icon={UserEdit} label="Profile" onClick={() => setIsEditProfileOpen(true)} testId="row-edit-profile" />
            {isCreator && currentUser?.id && (
              <MenuRow icon={Eye} label="Public profile" href={`/creator/${currentUser.id}`} testId="row-public-profile" />
            )}
            {isCreator || isAdmin ? (
              <MenuRow icon={Briefcase} label="Account" value={isAdmin ? 'Admin' : 'Creator'} chevron={false} testId="account-type" />
            ) : (
              <MenuRow icon={Briefcase} label="Become a creator" onClick={() => setIsBecomeCreatorOpen(true)} testId="account-type" />
            )}
            {(isCreator || isVerifiedUser) && (
              <MenuRow
                icon={Verify}
                label="Verification"
                value={isVerifiedUser ? verificationValue : <span className="text-[#9747FF]">Get verified</span>}
                {...(!isVerifiedUser && currentUser?.id ? { href: `/creator/${currentUser.id}?verify=1` } : { chevron: false })}
                testId="verification-status"
              />
            )}
            {currentUser?.isEmailVerified === false ? (
              <MenuRow
                icon={Sms}
                label="Email"
                value={<span className="text-amber-700 dark:text-amber-400">Confirm</span>}
                href={`/verify-email?email=${encodeURIComponent(userEmail)}`}
                testId="email-status"
              />
            ) : (
              <MenuRow icon={Sms} label="Email" value={currentUser?.isEmailVerified ? 'Confirmed' : userEmail} chevron={false} testId="email-status" />
            )}
          </Section>

          <Section title="Preferences">
            <MenuRow
              icon={ShieldTick}
              label="Privacy"
              value={privacy.publicProfile ? 'Public' : 'Private'}
              onClick={() => setIsPrivacyOpen(true)}
              testId="row-privacy"
            />
            <MenuRow icon={Notification} label="Notifications" onClick={() => setIsNotificationsOpen(true)} testId="row-notifications" />
            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              onClick={() => setTheme(isDark ? 'light' : 'dark')}
              className="w-full min-h-[60px] flex items-center gap-4 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#9747FF]/40 rounded-[8px]"
              data-testid="row-theme"
            >
              <Moon size={22} color="currentColor" variant="Linear" className="shrink-0 text-[#111827] dark:text-gray-200" />
              <span className="flex-1 text-[16px] text-[#111827] dark:text-gray-100">Dark mode</span>
              <Toggle on={isDark} />
            </button>
            {isStandalone ? (
              <MenuRow icon={ImportCurve} label="App" value="Installed" chevron={false} />
            ) : (
              <MenuRow icon={ImportCurve} label="Install app" onClick={openInstallFlow} testId="row-install" />
            )}
            {(isPwaDebug || import.meta.env.DEV) && (
              <MenuRow icon={Activity} label="App diagnostics" onClick={() => setIsDiagnosticsOpen(true)} />
            )}
          </Section>

          <Section title="Security">
            <MenuRow icon={Lock1} label="Password" onClick={() => setIsPasswordOpen(true)} testId="row-password" />
            <MenuRow icon={MessageQuestion} label="Help" value="support@myartelab.com" href="mailto:support@myartelab.com" />
            <MenuRow icon={Logout} label="Sign out" danger onClick={() => setIsLogoutOpen(true)} testId="row-sign-out" />
          </Section>

          {/* Your posts */}
          <section className="pt-8">
            <div className="flex items-baseline justify-between pb-2">
              <h2 className="text-[18px] font-semibold text-[#111827] dark:text-gray-50">Your posts</h2>
              {myPosts.length > 0 && <span className="text-[13px] text-gray-500 dark:text-gray-400">{myPosts.length}</span>}
            </div>
            {isLoadingPosts ? (
              <div className="py-12 flex justify-center">
                <Spinner size="md" variant="primary" />
              </div>
            ) : myPosts.length === 0 ? (
              <div className="py-10 flex flex-col items-center text-center">
                <p className="text-[15px] text-gray-500 dark:text-gray-400">No posts yet</p>
                {isCreator && (
                  <a href="/home" className={cn(SECONDARY_BUTTON, 'mt-4 w-auto px-6 h-[44px]')}>
                    Create a post
                  </a>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#e5e7eb] dark:divide-[#2a2b2d] -mx-3 sm:mx-0">
                {myPosts.map((post) => (
                  <SocialFeedCard
                    key={post._id}
                    post={post}
                    onPostUpdated={handlePostUpdated}
                    onPostDeleted={() => {
                      setMyPosts((prev) => prev.filter((p) => p._id !== post._id && (p as any).serviceId !== post._id));
                    }}
                  />
                ))}
              </div>
            )}
          </section>
        </main>

        <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />
      </div>

      {/* Edit profile */}
      <ActionScreen
        open={isEditProfileOpen}
        onClose={closeScreen(() => {
          setIsEditProfileOpen(false);
          loadForm();
        })}
        title="Edit profile"
        busy={isSaving}
        testId="edit-profile-screen"
        footer={
          <button type="button" onClick={handleSaveProfile} disabled={isSaving} className={PRIMARY_BUTTON} data-testid="save-profile">
            {isSaving ? <Spinner size="sm" variant="white" /> : 'Save'}
          </button>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-4">
            <label>
              <span className={LABEL}>First name</span>
              <Input variant="line" value={profileForm.firstName} onChange={setField('firstName')} className={FIELD} />
            </label>
            <label>
              <span className={LABEL}>Last name</span>
              <Input variant="line" value={profileForm.lastName} onChange={setField('lastName')} className={FIELD} />
            </label>
          </div>
          <label>
            <span className={LABEL}>Phone</span>
            <Input variant="line" type="tel" value={profileForm.phoneNumber} onChange={setField('phoneNumber')} className={FIELD} />
          </label>
          <label>
            <span className={LABEL}>City</span>
            <Input variant="line" value={profileForm.localArea} onChange={setField('localArea')} className={FIELD} />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label>
              <span className={LABEL}>State</span>
              <Input variant="line" value={profileForm.state} onChange={setField('state')} className={FIELD} />
            </label>
            <label>
              <span className={LABEL}>Country</span>
              <Input variant="line" value={profileForm.country} onChange={setField('country')} className={FIELD} />
            </label>
          </div>
          <label>
            <span className="flex items-baseline justify-between">
              <span className={LABEL}>Bio</span>
              <span className="text-[12px] text-gray-400">{profileForm.bio.length}/500</span>
            </span>
            <textarea
              value={profileForm.bio}
              onChange={setField('bio')}
              maxLength={500}
              rows={3}
              className="w-full py-2 border-0 border-b border-gray-200 dark:border-[#2f3032] bg-transparent text-[16px] text-[#111827] dark:text-gray-100 outline-none focus:border-[#9747FF] resize-none"
            />
          </label>
          <label>
            <span className={LABEL}>Skills</span>
            <Input
              variant="line"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Branding, Photography"
              className={FIELD}
            />
          </label>
        </div>
        {formError && <ErrorLine>{formError}</ErrorLine>}
      </ActionScreen>

      {/* Password */}
      <ActionScreen
        open={isPasswordOpen}
        onClose={closeScreen(() => {
          setIsPasswordOpen(false);
          setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        })}
        title="Password"
        busy={isSaving}
        testId="password-screen"
        footer={
          <button type="button" onClick={handleChangePassword} disabled={isSaving} className={PRIMARY_BUTTON} data-testid="save-password">
            {isSaving ? <Spinner size="sm" variant="white" /> : 'Update password'}
          </button>
        }
      >
        <div className="flex flex-col gap-5">
          <label>
            <span className={LABEL}>Current password</span>
            <Input
              type="password"
              variant="line"
              autoComplete="current-password"
              value={passwordForm.currentPassword}
              onChange={(e) => setPasswordForm((p) => ({ ...p, currentPassword: e.target.value }))}
              className={FIELD}
            />
          </label>
          <label>
            <span className={LABEL}>New password</span>
            <Input
              type="password"
              variant="line"
              autoComplete="new-password"
              value={passwordForm.newPassword}
              onChange={(e) => setPasswordForm((p) => ({ ...p, newPassword: e.target.value }))}
              className={FIELD}
            />
            <span className="mt-1.5 block text-[13px] text-gray-500 dark:text-gray-400">8+ characters, upper and lower case</span>
          </label>
          <label>
            <span className={LABEL}>Confirm new password</span>
            <Input
              type="password"
              variant="line"
              autoComplete="new-password"
              value={passwordForm.confirmPassword}
              onChange={(e) => setPasswordForm((p) => ({ ...p, confirmPassword: e.target.value }))}
              className={FIELD}
            />
          </label>
        </div>
        {formError && <ErrorLine>{formError}</ErrorLine>}
      </ActionScreen>

      {/* Privacy */}
      <ActionScreen
        open={isPrivacyOpen}
        onClose={closeScreen(() => {
          setIsPrivacyOpen(false);
          loadForm();
        })}
        title="Privacy"
        busy={isSaving}
        testId="privacy-screen"
        footer={
          <button type="button" onClick={handleSavePrivacy} disabled={isSaving} className={PRIMARY_BUTTON} data-testid="save-privacy">
            {isSaving ? <Spinner size="sm" variant="white" /> : 'Save'}
          </button>
        }
      >
        <div className={LIST}>
          {(
            [
              ['publicProfile', 'Public profile'],
              ['showActivity', 'Show when I’m active'],
              ['allowMessages', 'Allow messages'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="min-h-[60px] flex items-center justify-between gap-4 cursor-pointer">
              <span className="text-[16px] text-[#111827] dark:text-gray-100">{label}</span>
              <Switch checked={privacy[key]} onCheckedChange={(checked) => setPrivacy((prev) => ({ ...prev, [key]: checked }))} />
            </label>
          ))}
        </div>
        {formError && <ErrorLine>{formError}</ErrorLine>}
      </ActionScreen>

      {/* Notifications: what exists today (no per-channel switches: the backend does not store them) */}
      <ActionScreen
        open={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        title="Notifications"
        footer={
          <a href="/notifications" className={PRIMARY_BUTTON}>
            Open notifications
          </a>
        }
      >
        <div className={LIST} data-testid="notifications-info">
          <MenuRow icon={Notification} label="In the app" value="On" chevron={false} />
          <MenuRow icon={Sms} label="Email" value={userEmail || 'On'} chevron={false} />
        </div>
        <p className="mt-4 text-[13px] text-gray-500 dark:text-gray-400">To stop emails, write to support@myartelab.com.</p>
      </ActionScreen>

      {/* Become a creator */}
      <ActionScreen
        open={isBecomeCreatorOpen}
        onClose={() => setIsBecomeCreatorOpen(false)}
        title=""
        center
        footer={
          <a href="/register?role=creator" className={PRIMARY_BUTTON}>
            Get started
          </a>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span className="w-[88px] h-[88px] rounded-full bg-[#9747FF]/10 text-[#9747FF] flex items-center justify-center">
            <Briefcase size={36} color="currentColor" variant="Linear" />
          </span>
          <p className="mt-6 text-[24px] font-bold text-[#111827] dark:text-gray-50">Become a creator</p>
          <p className="mt-2 max-w-[300px] text-[15px] leading-relaxed text-gray-500 dark:text-gray-400">
            Share your work, get booked and get paid in USDC.
          </p>
        </div>
      </ActionScreen>

      {/* Sign out */}
      <ActionScreen
        open={isLogoutOpen}
        onClose={() => setIsLogoutOpen(false)}
        title=""
        center
        testId="logout-screen"
        footer={
          <button type="button" onClick={handleLogout} className={DANGER_BUTTON} data-testid="confirm-sign-out">
            Sign out
          </button>
        }
      >
        <div className="flex flex-col items-center text-center">
          <span className="w-[88px] h-[88px] rounded-full bg-red-50 dark:bg-red-500/10 text-red-600 flex items-center justify-center">
            <Logout size={36} color="currentColor" variant="Linear" />
          </span>
          <p className="mt-6 text-[24px] font-bold text-[#111827] dark:text-gray-50">Sign out?</p>
          <p className="mt-2 text-[15px] text-gray-500 dark:text-gray-400">You’ll need to sign in again.</p>
        </div>
      </ActionScreen>

      {/* Result */}
      <ActionScreen
        open={!!result}
        onClose={() => setResult(null)}
        title=""
        center
        footer={
          <button type="button" onClick={() => setResult(null)} className={PRIMARY_BUTTON}>
            Done
          </button>
        }
      >
        {result && <ResultView tone="success" title={result.title} line={result.line} />}
      </ActionScreen>

      <PwaDiagnosticsModal isOpen={isDiagnosticsOpen} onClose={() => setIsDiagnosticsOpen(false)} />
    </div>
  );
}

// Also export as Profile for alias compatibility
export const Profile = Settings;
export default Settings;
