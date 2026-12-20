import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { VerificationCodeScreen } from '@/components/auth/VerificationCodeScreen';
import { useSEO } from '@/hooks/useSEO';

export function VerifyEmail() {
  useSEO({ title: 'Verify Email', noindex: true });
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { verifyEmail, resendVerification, user } = useAuth();
  const [targetEmail, setTargetEmail] = useState('');

  useEffect(() => {
    const urlEmail = searchParams.get('email');
    const storedEmail = sessionStorage.getItem('pendingVerificationEmail');
    const resolvedEmail = urlEmail || storedEmail || user?.email || '';
    setTargetEmail(resolvedEmail);
  }, [searchParams, user]);

  const handleVerify = async (code: string) => {
    await verifyEmail(code, targetEmail || undefined);
    // Clear pending email upon success
    sessionStorage.removeItem('pendingVerificationEmail');
    navigate('/home');
  };

  const handleResend = async () => {
    await resendVerification(targetEmail || undefined);
  };

  return (
    <>
      <VerificationCodeScreen
        email={targetEmail}
        heading="Check your email"
        subheadingPrefix="Enter the 6-digit code sent to "
        onVerify={handleVerify}
        onResend={handleResend}
        onBack={() => navigate('/login')}
        submitButtonText="Verify"
      />
    </>
  );
}
