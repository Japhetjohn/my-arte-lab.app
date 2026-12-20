import { useState, useEffect, useRef, useMemo } from 'react';
import { LINE_INPUT } from '@/components/ui/fieldStyles';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { walletService } from '@/lib/api';
import { useNetworkFee, formatFee } from '@/lib/networkFee';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { ArrowLeft,
  AlertCircle,
  Copy,
  CheckCircle2,
  ChevronDown,
  Building2,
  X,
  Landmark,
  Wallet,
  Search,
  Check,
  Clock,
  ShieldAlert,
} from 'lucide-react';
import { FULL_PAGE_SHEET } from '@/components/booking/BookingScreen';
import { formatUsdcNumber } from '@/lib/walletDisplay';
import { Spinner } from '@/components/ui/spinner';
import { MethodRow } from './SheetParts';
import { toast } from '@/components/ui/sonner';

interface WithdrawCorridor {
  country: string;
  currencies: string[];
  continent?: string | null;
  channels: string[];
  defaultChannel: string;
  settlementTime?: Record<string, string>;
  payoutLimit?: Record<string, any>;
}

interface WithdrawQuote {
  /** Present when the provider returned a fee; feeProvided is false when the values are placeholders. */
  fee?: { total: number; platform?: number; developer?: number; currency: string };
  feeProvided?: boolean;
  /** Network fee Switch charges your wallet for sending this payout, quoted live; you pay it on top. */
  networkFee?: { amount: number; currency: string };
  rate: number;
  expiry: string;
  settlement: string;
  channel: string;
  source: {
    amount: number;
    amountUsd?: number;
    currency: string;
    network: string;
  };
  destination: {
    amount: number;
    amountUsd?: number;
    currency: string;
    network: string;
    asset: string;
  };
}

interface Institution {
  id?: string;
  name: string;
  code: string;
  logo?: string;
}

interface TopBankDefinition {
  name: string;
  code: string;
  aliases: string[];
}

// Top 10 priority commercial & neo-banks for Nigeria
const NIGERIA_TOP_BANKS: TopBankDefinition[] = [
  { name: 'Access Bank', code: '000014', aliases: ['access'] },
  { name: 'GTBank (Guaranty Trust Bank)', code: '000013', aliases: ['guaranty trust', 'gtbank', 'gtb'] },
  { name: 'Zenith Bank', code: '000015', aliases: ['zenith'] },
  { name: 'United Bank for Africa (UBA)', code: '000004', aliases: ['united bank for africa', 'uba'] },
  { name: 'First Bank of Nigeria', code: '000016', aliases: ['first bank'] },
  { name: 'Kuda Bank', code: '090267', aliases: ['kuda'] },
  { name: 'OPay', code: '100004', aliases: ['opay', 'paycom'] },
  { name: 'PalmPay', code: '100033', aliases: ['palmpay'] },
  { name: 'Moniepoint', code: '090405', aliases: ['moniepoint'] },
  { name: 'Fidelity Bank', code: '000007', aliases: ['fidelity'] },
];

interface ActiveWithdrawal {
  reference: string;
  status: string;
  switchStatus?: string;
  amount: number;
  usdcAmount: number;
  fiatAmount: number;
  currency: string;
  fiatCurrency: string;
  channel: string;
  beneficiary: {
    account_number?: string;
    account_name?: string;
    bank_name?: string;
    bank_code?: string;
    mobile_number?: string;
    mobile_network?: string;
  };
  failureReason?: string;
  createdAt?: string;
}

interface WithdrawModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableBalance?: number;
  solanaAddress?: string | null;
  userCountry?: {
    countryCode: string | null;
    countryName: string;
    defaultCurrency: string;
  } | null;
  paymentCapabilities?: any | null;
  onSuccess?: () => void;
}

const getCurrencySymbol = (code: string): string => {
  switch ((code || '').toUpperCase()) {
    case 'NGN':
      return '₦';
    case 'GHS':
      return 'GH₵';
    case 'KES':
      return 'KSh';
    case 'USD':
      return '$';
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'ZAR':
      return 'R';
    default:
      return code || '$';
  }
};

type WithdrawStep =
  | 'select-method'
  | 'bank-amount'
  | 'bank-details'
  | 'bank-review'
  | 'bank-status'
  | 'wallet-amount'
  | 'wallet-review'
  | 'wallet-submitted';

export function WithdrawModal({
  isOpen,
  onClose,
  availableBalance = 0,
  solanaAddress,
  userCountry,
  paymentCapabilities,
  onSuccess,
}: WithdrawModalProps) {
  const isMobile = useIsMobile();

  // Navigation state machine matching AddFundsModal
  const [step, setStep] = useState<WithdrawStep>('select-method');

  // Corridors & Bank funding state
  const [corridors, setCorridors] = useState<WithdrawCorridor[]>([]);
  const [selectedCountry, setSelectedCountry] = useState<string>(
    userCountry?.countryCode || 'NG'
  );
  const [selectedCurrency, setSelectedCurrency] = useState<string>(
    userCountry?.defaultCurrency || 'NGN'
  );
  const [selectedChannel, setSelectedChannel] = useState<string>('BANK');
  const [amountUsdc, setAmountUsdc] = useState<string>('');

  // Institutions & Beneficiary state
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [selectedBankCode, setSelectedBankCode] = useState<string>('');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [accountName, setAccountName] = useState<string>('');
  const [bankSearch, setBankSearch] = useState<string>('');
  const [isBankPickerOpen, setIsBankPickerOpen] = useState<boolean>(false);
  const bankDropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Verification & Quote state
  const [isVerifyingAccount, setIsVerifyingAccount] = useState<boolean>(false);
  const [verifiedName, setVerifiedName] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const verificationReqIdRef = useRef<number>(0);
  const [quote, setQuote] = useState<WithdrawQuote | null>(null);
  // One idempotency key per reviewed quote: retrying the same review reuses it; a new quote gets a new key.
  const withdrawKeyRef = useRef<string | null>(null);
  const bankSubmitRef = useRef(false);
  const solanaSubmitRef = useRef(false);
  // One idempotency key per Solana review: retries of the same review reuse it (server rejects duplicates).
  const solanaKeyRef = useRef<string | null>(null);
  const [solanaResult, setSolanaResult] = useState<{
    amount: number;
    toAddress: string;
    reference?: string;
    transactionHash?: string | null;
    explorerUrl?: string | null;
    status?: string;
    networkConfirmed?: boolean;
    needsReview?: boolean;
    failureReason?: string | null;
  } | null>(null);
  const [quoteSecondsLeft, setQuoteSecondsLeft] = useState<number | null>(null);

  const onSuccessRef = useRef(onSuccess);
  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);
  const solanaRef = solanaResult?.reference;
  const solanaInFlight = solanaResult?.status === 'pending' || solanaResult?.status === 'processing';
  useEffect(() => {
    if (!isOpen || step !== 'wallet-submitted' || !solanaRef || !solanaInFlight) return;
    let cancelled = false;
    let attempts = 0;
    const timer = window.setInterval(async () => {
      attempts += 1;
      if (attempts > 30) {
        window.clearInterval(timer);
        return;
      }
      try {
        const res = await walletService.getSolanaWithdrawalStatus(solanaRef);
        const d = res.data?.data;
        if (!cancelled && d) {
          setSolanaResult((prev) =>
            prev
              ? {
                  ...prev,
                  status: d.status,
                  networkConfirmed: Boolean(d.networkConfirmed),
                  needsReview: Boolean(d.needsReview),
                  failureReason: d.failureReason || null,
                  transactionHash: d.transactionHash || prev.transactionHash,
                  explorerUrl: d.explorerUrl || prev.explorerUrl,
                }
              : prev
          );
          if (d.status !== 'pending' && d.status !== 'processing') {
            window.clearInterval(timer);
            onSuccessRef.current?.();
          }
        }
      } catch {
        /* keep the last known state; the user can close and check history */
      }
    }, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, step, solanaRef, solanaInFlight]);

  // External Wallet state
  const [walletAmount, setWalletAmount] = useState<string>('');
  const [destinationAddress, setDestinationAddress] = useState<string>('');
  const [isSubmittingSolana, setIsSubmittingSolana] = useState<boolean>(false);
  // Network fee for the Solana withdrawal, quoted live while the review screen is open. You pay it on top.
  const solanaFee = useNetworkFee(
    step === 'wallet-review' && parseFloat(walletAmount || '0') > 0 ? { for: 'withdrawal', amount: parseFloat(walletAmount) } : null
  );

  // Status & Transaction Tracking
  const [isLoadingCorridors, setIsLoadingCorridors] = useState<boolean>(false);
  const [isLoadingInstitutions, setIsLoadingInstitutions] = useState<boolean>(false);
  const [isLoadingQuote, setIsLoadingQuote] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [activeWithdrawal, setActiveWithdrawal] = useState<ActiveWithdrawal | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const pollIntervalRef = useRef<any>(null);
  const timerIntervalRef = useRef<any>(null);

  // Mobile virtual keyboard & viewport recovery effect (identical to AddFundsModal)
  useEffect(() => {
    if (!isOpen) return;

    const resetViewport = () => {
      if (typeof window !== 'undefined') {
        if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
        const drawerElements = document.querySelectorAll<HTMLElement>(
          '[data-vaul-drawer], [data-slot="drawer-content"]'
        );
        drawerElements.forEach((el) => {
          el.style.removeProperty('bottom');
          el.style.removeProperty('height');
          el.style.removeProperty('transform');
        });
      }
    };

    const handleFocusOut = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        setTimeout(resetViewport, 120);
      }
    };

    const handleVisualViewportResize = () => {
      if (window.visualViewport && window.visualViewport.height >= window.innerHeight - 60) {
        resetViewport();
      }
    };

    document.addEventListener('focusout', handleFocusOut);
    window.visualViewport?.addEventListener('resize', handleVisualViewportResize);

    return () => {
      document.removeEventListener('focusout', handleFocusOut);
      window.visualViewport?.removeEventListener('resize', handleVisualViewportResize);
      resetViewport();
    };
  }, [isOpen, step]);

  // Click-outside and Escape key handler for bank picker dropdown
  useEffect(() => {
    if (!isBankPickerOpen) return;

    // Auto-focus search input when opened
    const timer = setTimeout(() => {
      searchInputRef.current?.focus({ preventScroll: true });
    }, 50);

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (bankDropdownRef.current && !bankDropdownRef.current.contains(e.target as Node)) {
        setIsBankPickerOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsBankPickerOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isBankPickerOpen]);

  // Load supported withdrawal corridors on open
  useEffect(() => {
    if (!isOpen) {
      // Reset state on close
      setSolanaResult(null);
      withdrawKeyRef.current = null;
      solanaKeyRef.current = null;
      setStep('select-method');
      setAmountUsdc('');
      setWalletAmount('');
      setDestinationAddress('');
      setSelectedBankCode('');
      setAccountNumber('');
      setAccountName('');
      setVerifiedName(null);
      setVerificationError(null);
      setQuote(null);
      setActiveWithdrawal(null);
      setErrorMessage(null);
      setCopiedField(null);
      setIsBankPickerOpen(false);
      setBankSearch('');
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      return;
    }

    // Pre-populate last used external Solana address if available
    try {
      const saved = localStorage.getItem('myartelab_last_solana_withdraw_addr');
      if (saved && !destinationAddress) {
        setDestinationAddress(saved);
      }
    } catch (_) {}

    let isMounted = true;
    const fetchCorridors = async () => {
      setIsLoadingCorridors(true);
      try {
        const res = await walletService.getWithdrawOptions();
        const corridorsList = res.data?.data?.corridors || [];
        if (isMounted) {
          setCorridors(corridorsList);
          const targetCountry = userCountry?.countryCode || 'NG';
          const match = corridorsList.find((c: WithdrawCorridor) => c.country === targetCountry);
          if (match && match.currencies?.length > 0) {
            setSelectedCountry(match.country);
            setSelectedCurrency(userCountry?.defaultCurrency || match.currencies[0] || 'NGN');
            const defaultChan = match.channels?.includes('BANK') ? 'BANK' : (match.channels?.[0] || 'BANK');
            setSelectedChannel(defaultChan);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          console.warn('[WithdrawModal] Could not fetch corridors:', err.message);
        }
      } finally {
        if (isMounted) {
          setIsLoadingCorridors(false);
        }
      }
    };

    fetchCorridors();
    return () => {
      isMounted = false;
    };
  }, [isOpen, userCountry]);

  // Display only: floor to the cent so the modal never shows more than can be spent (matches the wallet page).
  const availableDisplay = formatUsdcNumber(Math.floor((Number(availableBalance) || 0) * 100) / 100);

  // Determine if bank off-ramp is genuinely supported for the user's country
  const isBankSupported = useMemo(() => {
    const isExplicitlyBlocked =
      paymentCapabilities?.offramp?.supported === false ||
      paymentCapabilities?.offramp?.operationalStatus === 'BLOCKED_PROVIDER';

    if (isExplicitlyBlocked) return false;

    // Check if the corridor is in Switch's supported off-ramp corridors with BANK channel
    return corridors.some(
      (c) => c.country === selectedCountry && c.channels?.includes('BANK')
    );
  }, [paymentCapabilities, corridors, selectedCountry]);

  // Fetch institutions list when opening bank-details
  useEffect(() => {
    if (!isOpen || (step !== 'bank-details' && step !== 'bank-amount')) return;
    if (institutions.length > 0) return;

    let isMounted = true;
    const fetchInstitutionsList = async () => {
      setIsLoadingInstitutions(true);
      try {
        const res = await walletService.getInstitutions(selectedCountry);
        const list = res.data?.data || [];
        if (isMounted) {
          setInstitutions(list);
        }
      } catch (err: any) {
        if (isMounted) {
          console.warn('[WithdrawModal] Failed to load institutions:', err.message);
          setInstitutions([]);
        }
      } finally {
        if (isMounted) {
          setIsLoadingInstitutions(false);
        }
      }
    };

    fetchInstitutionsList();
    return () => {
      isMounted = false;
    };
  }, [isOpen, step, selectedCountry, institutions.length]);

  // Automatic account resolution when account number reaches required digits and bank is chosen
  useEffect(() => {
    if (step !== 'bank-details') return;
    const cleanAcc = accountNumber.trim();
    const isRequiredLength = selectedCountry === 'NG' ? cleanAcc.length === 10 : cleanAcc.length >= 8;

    // Immediately clear previous verification and error when inputs change
    setVerifiedName(null);
    setAccountName('');
    setVerificationError(null);

    if (selectedBankCode && isRequiredLength) {
      const currentReqId = ++verificationReqIdRef.current;
      setIsVerifyingAccount(true);

      walletService
        .resolveAccount({
          country: selectedCountry,
          bankCode: selectedBankCode,
          accountNumber: cleanAcc,
        })
        .then((res) => {
          // Guard against race conditions from out-of-order responses
          if (verificationReqIdRef.current !== currentReqId) return;

          const data = res.data?.data;
          const resolved = data?.account_name || data?.accountName || data?.holder_name;
          if (resolved) {
            setVerifiedName(resolved);
            setAccountName(resolved);
            setVerificationError(null);
          } else {
            setVerifiedName(null);
            setAccountName('');
            setVerificationError("We couldn't verify this account. Please check the bank and account number.");
          }
        })
        .catch((err) => {
          if (verificationReqIdRef.current !== currentReqId) return;
          console.warn('[WithdrawModal] Could not resolve account:', err.message);
          setVerifiedName(null);
          setAccountName('');
          const errorDetail = err.response?.data?.error || err.response?.data?.message;
          setVerificationError(
            errorDetail && typeof errorDetail === 'string' && errorDetail.length < 100
              ? errorDetail
              : "We couldn't verify this account. Please check the bank and account number."
          );
        })
        .finally(() => {
          if (verificationReqIdRef.current === currentReqId) {
            setIsVerifyingAccount(false);
          }
        });
    } else {
      verificationReqIdRef.current++;
      setIsVerifyingAccount(false);
    }
  }, [accountNumber, selectedBankCode, selectedCountry, step]);

  // Quote countdown timer
  useEffect(() => {
    if (!quote?.expiry) {
      setQuoteSecondsLeft(null);
      return;
    }

    const expiryTime = new Date(quote.expiry).getTime();
    const updateCountdown = () => {
      const remainingMs = expiryTime - Date.now();
      const remainingSecs = Math.max(0, Math.floor(remainingMs / 1000));
      setQuoteSecondsLeft(remainingSecs);
      if (remainingSecs <= 0 && timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
      }
    };

    updateCountdown();
    timerIntervalRef.current = setInterval(updateCountdown, 1000);

    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    };
  }, [quote]);

  // Real-time status polling for in-flight bank withdrawal
  useEffect(() => {
    if (step !== 'bank-status' || !activeWithdrawal?.reference) {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      return;
    }

    const pollStatus = async () => {
      try {
        const res = await walletService.getWithdrawalStatus(activeWithdrawal.reference);
        const data = res.data?.data;
        if (data) {
          setActiveWithdrawal((prev) => (prev ? { ...prev, ...data } : null));

          if (data.status === 'completed') {
            toast.success('Withdrawal completed successfully!');
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
            if (onSuccess) onSuccess();
          } else if (data.status === 'failed' || data.status === 'reversed') {
            toast.error(data.failureReason || 'Withdrawal could not be completed. Reserved balance refunded.');
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
            if (onSuccess) onSuccess();
          }
        }
      } catch (err: any) {
        console.warn('[WithdrawModal] Polling error:', err.message);
      }
    };

    pollIntervalRef.current = setInterval(pollStatus, 4000);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [step, activeWithdrawal?.reference, onSuccess]);

  // Copy helper
  const copyToClipboard = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(label);
    toast.success(`${label} copied to clipboard`);
    setTimeout(() => setCopiedField(null), 2000);
  };

  // Close handler with full state reset
  const handleModalClose = () => {
    setIsBankPickerOpen(false);
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    onClose();
  };

  // Back button handler preserving form data
  const handleBack = () => {
    setIsBankPickerOpen(false);
    setErrorMessage(null);
    switch (step) {
      case 'bank-amount':
        setStep('select-method');
        break;
      case 'bank-details':
        setStep('bank-amount');
        break;
      case 'bank-review':
        setStep('bank-details');
        break;
      case 'bank-status':
        handleModalClose();
        break;
      case 'wallet-amount':
        setStep('select-method');
        break;
      case 'wallet-review':
        setStep('wallet-amount');
        break;
      case 'wallet-submitted':
        handleModalClose();
        break;
      default:
        setStep('select-method');
    }
  };

  // Header Title
  const getHeaderTitle = () => {
    switch (step) {
      case 'select-method':
        return 'Withdraw';
      case 'bank-amount':
        return 'Withdraw to bank';
      case 'bank-details':
        return 'Bank details';
      case 'bank-review':
        return 'Review withdrawal';
      case 'bank-status':
        return 'Withdrawal status';
      case 'wallet-amount':
        return 'Withdraw to wallet';
      case 'wallet-review':
        return 'Review transfer';
      case 'wallet-submitted':
        return 'Withdrawal submitted';
      default:
        return 'Withdraw';
    }
  };

  // Bank flow: Validate amount and advance to bank-details
  const handleProceedFromBankAmount = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const num = parseFloat(amountUsdc);
    if (isNaN(num) || num < 1) {
      setErrorMessage('Minimum withdrawal amount is 1 USDC');
      return;
    }
    if (num > availableBalance) {
      setErrorMessage(`Amount exceeds your available balance of ${availableDisplay} USDC`);
      return;
    }
    setErrorMessage(null);
    setStep('bank-details');
  };

  // Bank flow: Request quote and advance to review
  const handleProceedToBankReview = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const num = parseFloat(amountUsdc);

    if (!selectedBankCode) {
      setErrorMessage('Please select your destination bank');
      return;
    }
    const cleanAcc = accountNumber.trim();
    const reqLen = selectedCountry === 'NG' ? 10 : 8;
    if (!cleanAcc || cleanAcc.length < reqLen) {
      setErrorMessage(
        selectedCountry === 'NG'
          ? 'Please enter a valid 10-digit account number'
          : 'Please enter a valid account number'
      );
      return;
    }
    if (!verifiedName) {
      setErrorMessage('Please verify your account holder name before continuing');
      return;
    }

    setIsLoadingQuote(true);
    setErrorMessage(null);

    try {
      const res = await walletService.getWithdrawQuote({
        amount: num,
        country: selectedCountry,
        currency: selectedCurrency,
        channel: selectedChannel,
      });

      const quoteData = res.data?.data;
      if (quoteData) {
        setQuote(quoteData);
        withdrawKeyRef.current = `wth-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        setStep('bank-review');
      } else {
        setErrorMessage('Unable to retrieve payout exchange rate quote.');
      }
    } catch (err: any) {
      const msg = err.response?.data?.error || err.message || 'Failed to fetch withdrawal quote';
      setErrorMessage(msg);
    } finally {
      setIsLoadingQuote(false);
    }
  };

  // Bank flow: Submit authoritative withdrawal
  const handleConfirmBankWithdrawal = async () => {
    const num = parseFloat(amountUsdc);
    if (isNaN(num) || num <= 0) return;
    if (bankSubmitRef.current) return;
    bankSubmitRef.current = true;

    setIsSubmitting(true);
    setErrorMessage(null);

    const selectedBank = institutions.find((i) => i.code === selectedBankCode);
    const beneficiaryData = {
      holder_type: 'INDIVIDUAL',
      holder_name: verifiedName || accountName.trim() || 'Beneficiary',
      account_number: accountNumber.trim(),
      bank_code: selectedBankCode,
      bank_name: selectedBank?.name || 'Bank',
    };

    try {
      const res = await walletService.initiateWithdrawal({
        amount: num,
        country: selectedCountry,
        currency: selectedCurrency,
        channel: selectedChannel,
        beneficiary: beneficiaryData,
        idempotencyKey: withdrawKeyRef.current || undefined,
        narration: `MyArteLab Withdrawal to ${beneficiaryData.holder_name}`,
      });

      const data = res.data?.data;
      if (data) {
        setActiveWithdrawal({
          reference: data.reference,
          status: data.status || 'processing',
          switchStatus: data.switchStatus,
          amount: data.amount || num,
          usdcAmount: data.amount || num,
          fiatAmount: data.fiatAmount,
          currency: data.currency || 'USDC',
          fiatCurrency: data.fiatCurrency || selectedCurrency,
          channel: data.channel || 'BANK',
          beneficiary: data.beneficiary || beneficiaryData,
          createdAt: data.createdAt,
        });

        setStep('bank-status');
        toast.info('Withdrawal submitted. Waiting for confirmation');
        if (onSuccess) onSuccess();
      }
    } catch (err: any) {
      const msg = err.response?.data?.error || err.message || 'Failed to initiate withdrawal';
      setErrorMessage(`${msg} Trying again from this screen resends the same request reference, so the server can recognise it as a repeat.`);
      toast.error(msg);
    } finally {
      bankSubmitRef.current = false;
      setIsSubmitting(false);
    }
  };

  // External wallet flow: Handle reading from clipboard
  const handlePasteAddress = async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        toast.error("Couldn't paste. Paste it in manually");
        return;
      }
      const text = await navigator.clipboard.readText();
      const clean = text?.trim();
      if (!clean) {
        toast.error('Clipboard is empty.');
        return;
      }
      setDestinationAddress(clean);
      setErrorMessage(null);

      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(clean)) {
        toast.error("That's not a valid Solana address");
      } else if (solanaAddress && clean.toLowerCase() === solanaAddress.toLowerCase()) {
        toast.error("You can't withdraw to your own deposit address");
      } else {
        toast.success('Address pasted');
      }
    } catch (_) {
      toast.error("Couldn't paste. Paste it in manually");
    }
  };

  // External wallet flow: Validate and advance to review
  const handleProceedToWalletReview = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const num = parseFloat(walletAmount);
    const cleanAddr = destinationAddress.trim();

    if (isNaN(num) || num < 1) {
      setErrorMessage('Minimum withdrawal amount is 1 USDC');
      return;
    }
    if (num > availableBalance) {
      setErrorMessage(`Amount exceeds your available balance of ${availableDisplay} USDC`);
      return;
    }
    if (!cleanAddr) {
      setErrorMessage('Please enter a destination Solana address');
      return;
    }
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanAddr)) {
      setErrorMessage('Please enter a valid Solana wallet address (32–44 Base58 characters)');
      return;
    }
    if (solanaAddress && cleanAddr.toLowerCase() === solanaAddress.toLowerCase()) {
      setErrorMessage('Destination address cannot be your own MyArteLab deposit address');
      return;
    }

    setErrorMessage(null);
    solanaKeyRef.current = `sol-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setStep('wallet-review');
  };

  // External wallet flow: Submit on-chain Solana transfer
  const handleConfirmSolanaWithdrawal = async () => {
    const num = parseFloat(walletAmount);
    const cleanAddr = destinationAddress.trim();

    if (isNaN(num) || num < 1) {
      setErrorMessage('Minimum withdrawal amount is 1 USDC');
      toast.error('Minimum withdrawal amount is 1 USDC');
      return;
    }
    if (num > availableBalance) {
      const msg = `Amount exceeds your available balance of ${availableDisplay} USDC`;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }
    if (!cleanAddr || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanAddr)) {
      const msg = 'Please provide a valid Solana wallet address (32–44 Base58 characters)';
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }
    if (solanaAddress && cleanAddr.toLowerCase() === solanaAddress.toLowerCase()) {
      const msg = 'Destination address cannot be your own MyArteLab deposit address';
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (solanaSubmitRef.current) return;
    solanaSubmitRef.current = true;
    setIsSubmittingSolana(true);
    setErrorMessage(null);

    try {
      const res = await walletService.withdrawSolana({
        amount: num,
        solanaAddress: cleanAddr,
        idempotencyKey: solanaKeyRef.current || undefined,
      });

      if (res.data?.success) {
        try {
          localStorage.setItem('myartelab_last_solana_withdraw_addr', cleanAddr);
        } catch (_) {}

        const d = res.data?.data || {};
        setSolanaResult({
          amount: Number(d.amount) || num,
          toAddress: d.toAddress || cleanAddr,
          reference: d.reference || d.transactionId,
          transactionHash: d.transactionHash || null,
          explorerUrl: d.explorerUrl || null,
          status: d.status,
          networkConfirmed: Boolean(d.networkConfirmed),
          needsReview: Boolean(d.needsReview),
          failureReason: d.failureReason || null,
        });
        setStep('wallet-submitted');
        if (onSuccess) onSuccess();
      } else {
        const errorMsg = res.data?.error || 'Failed to process withdrawal';
        setErrorMessage(errorMsg);
        toast.error(errorMsg);
      }
    } catch (err: any) {
      const msg =
        err.response?.data?.error ||
        err.message ||
        'Withdrawal failed. Please check your address and balance.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      solanaSubmitRef.current = false;
      setIsSubmittingSolana(false);
    }
  };

  // Top 10 priority banks for Nigeria
  const topBanks = useMemo(() => {
    if (selectedCountry !== 'NG' || institutions.length === 0) return [];
    const result: Institution[] = [];
    const usedCodes = new Set<string>();

    for (const def of NIGERIA_TOP_BANKS) {
      let match = institutions.find((inst) => inst.code === def.code);
      if (!match) {
        match = institutions.find((inst) =>
          def.aliases.some((alias) => inst.name.toLowerCase().includes(alias))
        );
      }
      if (match && !usedCodes.has(match.code)) {
        usedCodes.add(match.code);
        result.push(match);
      }
    }
    return result;
  }, [institutions, selectedCountry]);

  // Remaining supported banks sorted alphabetically
  const otherBanks = useMemo(() => {
    if (selectedCountry !== 'NG') {
      return [...institutions].sort((a, b) => a.name.localeCompare(b.name));
    }
    const topCodes = new Set(topBanks.map((b) => b.code));
    return institutions
      .filter((inst) => !topCodes.has(inst.code))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [institutions, selectedCountry, topBanks]);

  // Filtered banks across the entire directory when searching
  const searchResults = useMemo(() => {
    if (!bankSearch.trim()) return [];
    const q = bankSearch.trim().toLowerCase();
    return institutions
      .filter(
        (inst) =>
          inst.name.toLowerCase().includes(q) ||
          inst.code.toLowerCase().includes(q)
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [institutions, bankSearch]);

  const selectedBank = institutions.find((i) => i.code === selectedBankCode);

  // Render Persistent Action Footer
  const renderFooterActions = () => {
    switch (step) {
      case 'select-method':
        return null;

      case 'bank-amount':
        return (
          <button
            type="button"
            onClick={handleProceedFromBankAmount}
            disabled={!amountUsdc || parseFloat(amountUsdc) < 1 || parseFloat(amountUsdc) > availableBalance}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            <span>Continue</span>
          </button>
        );

      case 'bank-details': {
        const cleanAcc = accountNumber.trim();
        const isAccValid = selectedCountry === 'NG' ? cleanAcc.length === 10 : cleanAcc.length >= 8;
        return (
          <button
            type="button"
            onClick={handleProceedToBankReview}
            disabled={
              isLoadingQuote ||
              isVerifyingAccount ||
              !selectedBankCode ||
              !isAccValid ||
              !verifiedName
            }
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            {isLoadingQuote ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Getting quote...</span>
              </>
            ) : isVerifyingAccount ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Verifying account...</span>
              </>
            ) : (
              <span>Continue</span>
            )}
          </button>
        );
      }

      case 'bank-review':
        return (
          <button
            type="button"
            onClick={handleConfirmBankWithdrawal}
            disabled={isSubmitting || (quoteSecondsLeft !== null && quoteSecondsLeft <= 0)}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            {isSubmitting ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Confirming withdrawal...</span>
              </>
            ) : (
              <span>Confirm withdrawal</span>
            )}
          </button>
        );

      case 'bank-status':
        return (
          <button
            type="button"
            onClick={handleModalClose}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center cursor-pointer shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            Done
          </button>
        );

      case 'wallet-amount': {
        const num = parseFloat(walletAmount || '0');
        const cleanAddr = destinationAddress.trim();
        const isValidAddr =
          /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(cleanAddr) &&
          (!solanaAddress || cleanAddr.toLowerCase() !== solanaAddress.toLowerCase());
        const isValidAmount = !isNaN(num) && num >= 1 && num <= availableBalance;

        return (
          <button
            type="button"
            onClick={handleProceedToWalletReview}
            disabled={!isValidAmount || !isValidAddr}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            <span>Continue</span>
          </button>
        );
      }

      case 'wallet-review':
        return (
          <button
            type="button"
            onClick={handleConfirmSolanaWithdrawal}
            disabled={isSubmittingSolana || !solanaFee.quote}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            {isSubmittingSolana ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Sending...</span>
              </>
            ) : (
              <span>Confirm transfer</span>
            )}
          </button>
        );

      case 'wallet-submitted':
        return (
          <button
            type="button"
            onClick={handleModalClose}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center cursor-pointer shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            Done
          </button>
        );

      default:
        return null;
    }
  };

  // Structured content with separated Header, Scrollable Body, and Fixed Footer
  const content = (
    <div className="flex flex-col h-full max-h-[100dvh] sm:max-h-[85vh] overflow-hidden text-gray-900 dark:text-[#e7e9ea]">
      {/* 1. Header Bar: Back button, Title, Close button */}
      <div className="shrink-0 flex items-center justify-between pb-1 bg-white dark:bg-black">
        <div className="flex items-center gap-2">
          {(isMobile || (step !== 'select-method' && step !== 'bank-status')) && (
            <button
              type="button"
              onClick={step === 'select-method' || step === 'bank-status' ? handleModalClose : handleBack}
              className="w-11 h-11 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-900 dark:hover:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-[#16181c] transition-colors cursor-pointer dark:text-[#71767b]"
              aria-label="Back"
            >
              <ArrowLeft className="w-[22px] h-[22px]" strokeWidth={1.9} />
            </button>
          )}
          <h2 className="text-[20px] font-semibold text-gray-900 dark:text-[#e7e9ea]">{getHeaderTitle()}</h2>
        </div>
        {!isMobile && (
        <button
          type="button"
          onClick={handleModalClose}
          className="w-11 h-11 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-[#e7e9ea] hover:bg-gray-100 dark:hover:bg-[#16181c] transition-colors cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
        )}
      </div>

      {/* 2. Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-4 px-0.5 space-y-4">
        {/* Step 1: Choose How to Withdraw */}
        {step === 'select-method' && (
          <div className="space-y-3 pt-1">
            <p className="text-[15px] text-gray-500 pb-1 dark:text-[#71767b]">
              Available: <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">{availableDisplay} USDC</span>
            </p>
            <MethodRow
              testId="method-bank"
              icon={<Landmark className="w-5 h-5" />}
              label="Bank account"
              badge={!isBankSupported ? (isLoadingCorridors ? 'Loading…' : 'Unavailable') : undefined}
              disabled={!isBankSupported}
              onClick={() => {
                setStep('bank-amount');
              }}
            />
            <MethodRow
              testId="method-crypto"
              icon={<Wallet className="w-5 h-5" />}
              label="Solana wallet"
              onClick={() => {
                setStep('wallet-amount');
              }}
            />
          </div>
        )}

        {/* Step: Bank Amount Input */}
        {step === 'bank-amount' && (
          <form onSubmit={handleProceedFromBankAmount} className="space-y-4">
            <div className="flex items-center justify-between text-[14px] px-1">
              <span className="text-gray-500 dark:text-[#71767b]">Available</span>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  {availableDisplay} USDC
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const maxVal = Math.floor(availableBalance * 100) / 100;
                    setAmountUsdc(String(maxVal > 0 ? maxVal : ''));
                    setErrorMessage(null);
                  }}
                  className="min-h-[44px] text-[15px] font-semibold text-[#9747FF] hover:text-[#8535ed] bg-purple-50 hover:bg-purple-100/80 px-2 rounded-[10px] transition-colors cursor-pointer dark:bg-[#9747FF]/15"
                >
                  Max
                </button>
              </div>
            </div>

            <div className="py-6 text-center bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 mb-2 dark:text-[#71767b]">
                Amount
              </p>
              <div className="inline-flex items-baseline justify-center">
                <span className="text-[18px] font-semibold text-gray-400 mr-1.5">USDC</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amountUsdc}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9.]/g, '');
                    setAmountUsdc(val);
                    setErrorMessage(null);
                  }}
                  placeholder="0.00"
                  className="text-[40px] sm:text-5xl font-bold tracking-tight text-gray-900 dark:text-[#e7e9ea] bg-transparent text-center focus:outline-none max-w-[240px] tabular-nums"
                  style={{ width: `${Math.max((amountUsdc || '').length, 4) + 0.5}ch` }}
                />
              </div>
            </div>


            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </form>
        )}

        {/* Step: Bank Account Details */}
        {step === 'bank-details' && (
          <form onSubmit={handleProceedToBankReview} className="space-y-4">
            {/* Amount confirmation chip */}
            <div className="flex items-center justify-between px-1 text-[14px]">
              <span className="text-gray-500 dark:text-[#71767b]">Amount</span>
              <span className="font-bold text-gray-900 dark:text-[#e7e9ea]">{formatUsdcNumber(parseFloat(amountUsdc || '0'))} USDC</span>
            </div>

            {/* 1. Bank Selection Dropdown / Selector (Form-anchored with zero mobile horizontal overflow) */}
            <div className="relative space-y-1.5" ref={bankDropdownRef}>
              <label className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Bank</label>
              <button
                type="button"
                onClick={() => setIsBankPickerOpen((prev) => !prev)}
                className={cn(LINE_INPUT, 'text-left flex items-center justify-between')}
                aria-expanded={isBankPickerOpen}
                aria-haspopup="listbox"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 shrink-0 dark:bg-[#16181c] dark:text-[#71767b]">
                    <Building2 className="w-3.5 h-3.5" />
                  </div>
                  <span className={selectedBank ? 'font-medium text-gray-900 truncate dark:text-[#e7e9ea]' : 'text-gray-400 dark:text-[#71767b]'}>
                    {selectedBank ? selectedBank.name : 'Choose'}
                  </span>
                </div>
                <ChevronDown
                  className={cn(
                    'w-4 h-4 text-gray-400 transition-transform duration-200 shrink-0',
                    isBankPickerOpen && 'rotate-180 text-gray-600 dark:text-[#71767b]'
                  )}
                />
              </button>

              {isBankPickerOpen && (
                <div
                  className="absolute left-0 right-0 top-[calc(100%+6px)] w-full z-50 bg-white dark:bg-[#16181c] border-0 rounded-[16px] shadow-[0_10px_38px_rgba(17,24,39,0.16)] overflow-hidden focus:outline-none"
                  role="listbox"
                  aria-label="Supported banks"
                >
                  {/* Search Input Header */}
                  <div className="p-2.5">
                    <div className="relative flex items-center">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={bankSearch}
                        onChange={(e) => setBankSearch(e.target.value)}
                        placeholder="Search banks"
                        className="w-full h-[48px] pl-9 pr-8 text-[16px] bg-black/[0.04] dark:bg-[#202327] rounded-full border-0 outline-none focus:outline-none placeholder:text-gray-500 dark:placeholder:text-[#71767b]"
                      />
                      {bankSearch && (
                        <button
                          type="button"
                          onClick={() => setBankSearch('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 rounded transition-colors cursor-pointer dark:hover:text-[#71767b]"
                          aria-label="Clear search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Dropdown Options List */}
                  <div
                    className="max-h-60 overflow-y-auto overscroll-contain text-xs"
                    data-vaul-no-drag
                  >
                    {isLoadingInstitutions ? (
                      <div className="py-8 flex items-center justify-center">
                        <Spinner size="md" variant="primary" />
                      </div>
                    ) : bankSearch.trim() ? (
                      /* Search active: Direct flat list */
                      searchResults.length > 0 ? (
                        searchResults.map((inst) => (
                          <button
                            key={inst.code}
                            type="button"
                            onClick={() => {
                              setSelectedBankCode(inst.code);
                              setIsBankPickerOpen(false);
                              setBankSearch('');
                              setVerifiedName(null);
                              setAccountName('');
                              setVerificationError(null);
                            }}
                            className={cn(
                              'min-h-[44px] w-full px-3.5 py-2.5 text-left hover:bg-gray-50 flex items-center justify-between cursor-pointer transition-colors text-[15px] dark:hover:bg-[#16181c]',
                              selectedBankCode === inst.code ? 'bg-purple-50/70 text-[#9747FF] font-semibold' : 'text-gray-800 dark:text-[#e7e9ea]'
                            )}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className={cn(
                                "w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px]",
                                selectedBankCode === inst.code ? "bg-purple-100 text-[#9747FF] dark:bg-[#9747FF]/20" : "bg-gray-100 text-gray-500 dark:bg-[#16181c] dark:text-[#71767b]"
                              )}>
                                <Building2 className="w-3.5 h-3.5" />
                              </div>
                              <span className="truncate font-medium">{inst.name}</span>
                            </div>
                            {selectedBankCode === inst.code && <Check className="w-3.5 h-3.5 text-[#9747FF] shrink-0" />}
                          </button>
                        ))
                      ) : (
                        <div className="py-8 px-4 text-center">
                          <p className="text-[14px] text-gray-600 dark:text-[#71767b]">No bank called "{bankSearch}"</p>
                                                  </div>
                      )
                    ) : (
                      /* Default state: Popular Banks first, then All Supported Banks */
                      <>
                        {topBanks.length > 0 && (
                          <div>
                            <div className="px-3.5 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-white dark:bg-[#16181c] sticky top-0 z-10">
                              Popular banks
                            </div>
                            {topBanks.map((inst) => (
                              <button
                                key={`top-${inst.code}`}
                                type="button"
                                onClick={() => {
                                  setSelectedBankCode(inst.code);
                                  setIsBankPickerOpen(false);
                                  setBankSearch('');
                                  setVerifiedName(null);
                                  setAccountName('');
                                  setVerificationError(null);
                                }}
                                className={cn(
                                  'min-h-[44px] w-full px-3.5 py-2.5 text-left hover:bg-gray-50 flex items-center justify-between cursor-pointer transition-colors text-[15px] dark:hover:bg-[#16181c]',
                                  selectedBankCode === inst.code ? 'bg-purple-50/70 text-[#9747FF] font-semibold' : 'text-gray-800 dark:text-[#e7e9ea]'
                                )}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className={cn(
                                    "w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold",
                                    selectedBankCode === inst.code ? "bg-purple-100 text-[#9747FF] dark:bg-[#9747FF]/20" : "bg-purple-50 text-[#9747FF] dark:bg-[#9747FF]/15"
                                  )}>
                                    ★
                                  </div>
                                  <span className="truncate font-medium">{inst.name}</span>
                                </div>
                                {selectedBankCode === inst.code && <Check className="w-3.5 h-3.5 text-[#9747FF] shrink-0" />}
                              </button>
                            ))}
                          </div>
                        )}

                        <div>
                          <div className="px-3.5 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-white dark:bg-[#16181c] sticky top-0 z-10">
                            All supported banks
                          </div>
                          {otherBanks.map((inst) => (
                            <button
                              key={`other-${inst.code}`}
                              type="button"
                              onClick={() => {
                                setSelectedBankCode(inst.code);
                                setIsBankPickerOpen(false);
                                setBankSearch('');
                                setVerifiedName(null);
                                setAccountName('');
                                setVerificationError(null);
                              }}
                              className={cn(
                                'min-h-[44px] w-full px-3.5 py-2.5 text-left hover:bg-gray-50 flex items-center justify-between cursor-pointer transition-colors text-[15px] dark:hover:bg-[#16181c]',
                                selectedBankCode === inst.code ? 'bg-purple-50/70 text-[#9747FF] font-semibold' : 'text-gray-800 dark:text-[#e7e9ea]'
                              )}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={cn(
                                  "w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px]",
                                  selectedBankCode === inst.code ? "bg-purple-100 text-[#9747FF] dark:bg-[#9747FF]/20" : "bg-gray-100 text-gray-500 dark:bg-[#16181c] dark:text-[#71767b]"
                                )}>
                                  <Building2 className="w-3 h-3" />
                                </div>
                                <span className="truncate font-medium">{inst.name}</span>
                              </div>
                              {selectedBankCode === inst.code && <Check className="w-3.5 h-3.5 text-[#9747FF] shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Account Number Form Field */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Account number</label>
                {accountNumber.length > 0 && (
                  <span
                    className={cn(
                      'text-[11px] font-medium transition-colors',
                      selectedCountry === 'NG'
                        ? accountNumber.length === 10
                          ? 'text-emerald-600'
                          : 'text-amber-600'
                        : accountNumber.length >= 8
                        ? 'text-emerald-600'
                        : 'text-amber-600'
                    )}
                  >
                    {selectedCountry === 'NG'
                      ? `${accountNumber.length}/10 digits`
                      : `${accountNumber.length} digits`}
                  </span>
                )}
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={selectedCountry === 'NG' ? 10 : 20}
                value={accountNumber}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, '');
                  setAccountNumber(val);
                  setErrorMessage(null);
                }}
                placeholder={selectedCountry === 'NG' ? '10-digit account number' : 'Enter account number'}
                className={cn(LINE_INPUT, 'font-mono tracking-wider placeholder:font-sans placeholder:tracking-normal')}
              />
            </div>

            {/* 3. Automatic Account Verification (Read-only Account Name) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Account name</label>
                {verifiedName && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 dark:bg-emerald-500/10">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    Verified
                  </span>
                )}
              </div>
              <div className="relative">
                <input
                  type="text"
                  readOnly
                  tabIndex={-1}
                  value={isVerifyingAccount ? '' : verifiedName || ''}
                  placeholder={isVerifyingAccount ? 'Checking…' : 'Shows after we check the account'}
                  className={cn(
                    LINE_INPUT,
                    'select-none cursor-default pr-10 font-medium',
                    verifiedName
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold tracking-wide uppercase'
                      : 'text-gray-500 dark:text-[#71767b]'
                  )}
                />
                <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
                  {isVerifyingAccount ? (
                    <Spinner size="sm" variant="primary" />
                  ) : verifiedName ? (
                    <Check className="w-4 h-4 text-emerald-600" />
                  ) : null}
                </div>
              </div>
              {verificationError && (
                <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 mt-1 dark:bg-red-500/10">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                  <span>{verificationError}</span>
                </div>
              )}
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </form>
        )}

        {/* Step: Bank Review Quote */}
        {step === 'bank-review' && quote && (
          <div className="space-y-4">
            {/* Prominent Net Payout Card */}
            <div className="text-center py-5 bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 dark:text-[#71767b]">
                They get
              </p>
              <div className="flex items-baseline justify-center mt-1">
                <span className="text-2xl font-light text-gray-400 mr-1">
                  {getCurrencySymbol(quote.destination.currency)}
                </span>
                <span className="text-4xl font-extrabold text-gray-900 tracking-tight dark:text-[#e7e9ea]">
                  {quote.destination.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-xs font-semibold text-gray-500 ml-2 dark:text-[#71767b]">
                  {quote.destination.currency}
                </span>
              </div>
            </div>

            {/* Breakdown Card */}
            <div className="px-4 py-2 bg-white dark:bg-transparent rounded-[16px] space-y-2.5 text-xs sm:text-sm">
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">You send</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">{formatUsdcNumber(quote.source.amount)} USDC</span>
              </div>

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Rate</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  1 USDC ≈ {quote.rate.toLocaleString('en-US', { maximumFractionDigits: 2 })} {quote.destination.currency}
                </span>
              </div>
              {quote.feeProvided && quote.fee && (
                <div className="flex justify-between items-center py-1 pt-2" data-testid="quote-fee">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Fee</span>
                  <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">
                    {quote.fee.total.toLocaleString('en-US', { maximumFractionDigits: 6 })} {quote.fee.currency}
                  </span>
                </div>
              )}

              {quote.networkFee && (
                <>
                  <div className="flex justify-between items-center py-1 pt-2" data-testid="network-fee">
                    <span className="text-gray-500 font-medium dark:text-[#71767b]">Network fee</span>
                    <span className="font-semibold text-gray-900 dark:text-[#e7e9ea] tabular-nums">{formatFee(quote.networkFee.amount)}</span>
                  </div>
                  <div className="flex justify-between items-center py-1 pt-2">
                    <span className="text-gray-500 font-medium dark:text-[#71767b]">From your balance</span>
                    <span className="font-bold text-gray-900 dark:text-[#e7e9ea] tabular-nums">
                      {formatFee(Math.round((quote.source.amount + quote.networkFee.amount) * 1e6) / 1e6)}
                    </span>
                  </div>
                </>
              )}

              {quote.settlement && (
                <div className="flex justify-between items-center py-1 pt-2">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Arrives</span>
                  <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">{quote.settlement}</span>
                </div>
              )}

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Bank</span>
                <span className="font-semibold text-gray-900 truncate max-w-[200px] text-right dark:text-[#e7e9ea]">
                  {selectedBank?.name || 'Not provided'}
                </span>
              </div>

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Account number</span>
                <span className="font-mono font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  {accountNumber.length > 4 ? `••••${accountNumber.slice(-4)}` : accountNumber}
                </span>
              </div>

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Account name</span>
                <span className="font-semibold text-gray-900 uppercase truncate max-w-[200px] text-right dark:text-[#e7e9ea]">
                  {verifiedName || accountName}
                </span>
              </div>
            </div>

            {quoteSecondsLeft !== null && (
              <div className="flex items-center justify-between px-2 text-[11px] text-gray-400">
                <span>Price held for</span>
                <span className={cn('font-mono font-semibold', quoteSecondsLeft < 15 ? 'text-amber-600' : 'text-gray-600 dark:text-[#71767b]')}>
                  {quoteSecondsLeft}s
                </span>
              </div>
            )}
            {quoteSecondsLeft !== null && quoteSecondsLeft <= 0 && (
              <p className="px-2 text-[13px] text-amber-700" role="status">
                Price expired. Go back to get a new one.
              </p>
            )}

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        )}

        {/* Step: Bank Status / Tracking */}
        {step === 'bank-status' && activeWithdrawal && (
          <div className="space-y-5 text-center py-2">
            <div className="flex justify-center pt-2">
              {activeWithdrawal.status === 'completed' ? (
                <div className="w-14 h-14 rounded-full bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 dark:bg-emerald-500/10">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
              ) : activeWithdrawal.status === 'failed' || activeWithdrawal.status === 'reversed' ? (
                <div className="w-14 h-14 rounded-full bg-red-50 border border-red-100 flex items-center justify-center text-red-600 dark:bg-red-500/10 dark:border-red-500/30">
                  <AlertCircle className="w-8 h-8" />
                </div>
              ) : (
                <div className="w-14 h-14 rounded-full bg-purple-50 border border-purple-100 flex items-center justify-center text-[#9747FF] dark:bg-[#9747FF]/15 dark:border-[#9747FF]/30">
                  <Clock className="w-8 h-8 animate-pulse" />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <h3 className="text-xl font-bold text-gray-900 tracking-tight dark:text-[#e7e9ea]">
                {activeWithdrawal.status === 'completed'
                  ? 'Withdrawal completed'
                  : activeWithdrawal.status === 'failed' || activeWithdrawal.status === 'reversed'
                  ? 'Withdrawal failed'
                  : 'Processing'}
              </h3>
              <p className="text-xs sm:text-sm text-gray-500 max-w-sm mx-auto leading-relaxed dark:text-[#71767b]">
                {activeWithdrawal.status === 'completed'
                  ? 'Sent to your bank.'
                  : activeWithdrawal.status === 'failed' || activeWithdrawal.status === 'reversed'
                  ? `${activeWithdrawal.failureReason || 'Not sent.'} The money is back in your balance.`
                  : ''}
              </p>
            </div>

            {/* Details Summary */}
            <div className="flex flex-col text-left text-[15px]">
              <div className="flex justify-between items-center py-2.5">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Reference</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-gray-900 dark:text-[#e7e9ea]">{activeWithdrawal.reference}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(activeWithdrawal.reference, 'Reference')}
                    className="w-[36px] h-[36px] flex items-center justify-center text-gray-400 hover:text-gray-700 transition-colors cursor-pointer dark:hover:text-[#e7e9ea]"
                    aria-label="Copy reference"
                  >
                    {copiedField === 'Reference' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center py-2.5">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Amount</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">{formatUsdcNumber(activeWithdrawal.usdcAmount)} USDC</span>
              </div>

              {activeWithdrawal.fiatAmount > 0 && (
                <div className="flex justify-between items-center py-2.5">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Local payout</span>
                  <span className="font-bold text-gray-900 dark:text-[#e7e9ea]">
                    {getCurrencySymbol(activeWithdrawal.fiatCurrency)}
                    {activeWithdrawal.fiatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {activeWithdrawal.fiatCurrency}
                  </span>
                </div>
              )}

              <div className="flex justify-between items-center py-2.5">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Destination</span>
                <span className="font-semibold text-gray-900 text-right truncate max-w-[200px] dark:text-[#e7e9ea]">
                  {activeWithdrawal.beneficiary?.bank_name} ••••{activeWithdrawal.beneficiary?.account_number?.slice(-4)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Step: External Wallet Amount & Address Input (Screen 1) */}
        {step === 'wallet-amount' && (
          <form onSubmit={handleProceedToWalletReview} className="space-y-4">
            <div className="flex items-center justify-between text-[14px] px-1">
              <span className="text-gray-500 dark:text-[#71767b]">Available</span>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  {availableDisplay} USDC
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const maxVal = Math.floor(availableBalance * 100) / 100;
                    setWalletAmount(String(maxVal > 0 ? maxVal : ''));
                    setErrorMessage(null);
                  }}
                  className="min-h-[44px] text-[15px] font-semibold text-[#9747FF] hover:text-[#8535ed] bg-purple-50 hover:bg-purple-100/80 px-2 rounded-[10px] transition-colors cursor-pointer dark:bg-[#9747FF]/15"
                >
                  Max
                </button>
              </div>
            </div>

            {/* Prominent Amount Card */}
            <div className="py-6 text-center bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 mb-2 dark:text-[#71767b]">
                Amount
              </p>
              <div className="inline-flex items-baseline justify-center">
                <span className="text-[18px] font-semibold text-gray-400 mr-1.5">USDC</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={walletAmount}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9.]/g, '');
                    setWalletAmount(val);
                    setErrorMessage(null);
                  }}
                  placeholder="0.00"
                  className="text-[40px] sm:text-5xl font-bold tracking-tight text-gray-900 dark:text-[#e7e9ea] bg-transparent text-center focus:outline-none max-w-[240px] tabular-nums"
                  style={{ width: `${Math.max((walletAmount || '').length, 4) + 0.5}ch` }}
                  autoFocus
                />
              </div>
            </div>

            {/* Destination Solana Wallet Address Input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[14px] font-medium text-gray-500 dark:text-[#71767b]">Solana address</label>
              </div>
              <div className="relative">
                <input
                  type="text"
                  value={destinationAddress}
                  onChange={(e) => {
                    setDestinationAddress(e.target.value.trim());
                    setErrorMessage(null);
                  }}
                  placeholder="Enter or paste Solana address"
                  className={cn(LINE_INPUT, 'pr-20 font-mono placeholder:font-sans')}
                />
                <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {destinationAddress ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDestinationAddress('');
                        setErrorMessage(null);
                      }}
                      className="p-1 text-gray-400 hover:text-gray-600 rounded-md transition-colors dark:hover:text-[#71767b]"
                      title="Clear address"
                      aria-label="Clear address"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handlePasteAddress}
                    className="min-h-[44px] px-2.5 text-[15px] font-semibold text-[#9747FF] bg-purple-50 hover:bg-purple-100/80 rounded-[10px] transition-colors cursor-pointer dark:bg-[#9747FF]/15"
                  >
                    Paste
                  </button>
                </div>
              </div>

              {/* Address validation feedback */}
              {destinationAddress && (
                <div className="pt-0.5 px-0.5">
                  {/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(destinationAddress) ? (
                    solanaAddress && destinationAddress.toLowerCase() === solanaAddress.toLowerCase() ? (
                      <p className="text-xs font-medium text-red-600 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        This is your own MyArteLab address
                      </p>
                    ) : null
                  ) : (
                    <p className="text-xs font-medium text-amber-600 flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      Invalid address
                    </p>
                  )}
                </div>
              )}
            </div>

            <p className="px-1 text-[13px] text-gray-500 dark:text-[#71767b]">Solana addresses only. Wrong network = lost funds.</p>

            {/* Error Message */}
            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </form>
        )}

        {/* Step: External Wallet Review & Confirmation (Screen 2) */}
        {step === 'wallet-review' && (
          <div className="space-y-4">
            <div className="text-center py-5 bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 dark:text-[#71767b]">
                Amount
              </p>
              <div className="flex items-baseline justify-center mt-1">
                <span className="text-4xl font-extrabold text-gray-900 tracking-tight tabular-nums dark:text-[#e7e9ea]">
                  {formatUsdcNumber(parseFloat(walletAmount || '0'))}
                </span>
                <span className="text-xs font-semibold text-[#9747FF] bg-purple-50 border border-purple-200/60 px-2 py-0.5 rounded-md ml-2 dark:bg-[#9747FF]/15">
                  USDC
                </span>
              </div>
            </div>

            <div className="px-4 py-2 bg-white dark:bg-transparent rounded-[16px] space-y-2.5 text-xs sm:text-sm">
              <div className="flex justify-between items-center py-1">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Network</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">Solana</span>
              </div>


              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Destination</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-xs font-semibold text-gray-900 dark:text-[#e7e9ea]" title={destinationAddress}>
                    {destinationAddress.length > 10
                      ? `${destinationAddress.slice(0, 4)}...${destinationAddress.slice(-4)}`
                      : destinationAddress}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(destinationAddress, 'Address')}
                    className="p-1 text-gray-400 hover:text-gray-700 transition-colors cursor-pointer dark:hover:text-[#e7e9ea]"
                    aria-label="Copy destination address"
                  >
                    {copiedField === 'Address' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">They get</span>
                <span className="font-bold text-gray-900 dark:text-[#e7e9ea]">{formatUsdcNumber(parseFloat(walletAmount || '0'))} USDC</span>
              </div>

              <div className="flex justify-between items-center py-1 pt-2" data-testid="network-fee">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Network fee</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea] tabular-nums">
                  {solanaFee.quote ? formatFee(solanaFee.quote.networkFee) : solanaFee.loading ? 'Checking…' : '—'}
                </span>
              </div>

              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">From your balance</span>
                <span className="font-bold text-gray-900 dark:text-[#e7e9ea] tabular-nums">
                  {solanaFee.quote ? formatFee(solanaFee.quote.total) : '—'}
                </span>
              </div>
            </div>

            {solanaFee.error && !solanaFee.loading && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>
                  {solanaFee.error}{' '}
                  <button type="button" onClick={solanaFee.retry} className="underline cursor-pointer">Try again</button>
                </span>
              </div>
            )}

            <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-[14px] flex items-start gap-2.5 text-[13px] text-amber-800 dark:text-amber-300">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                Transfers can't be reversed.
              </div>
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        )}

        {step === 'wallet-submitted' && solanaResult && (
          <div className="space-y-4 text-center py-2" data-testid="solana-submitted">
            <div className="flex justify-center pt-1">
              <div
                className={cn(
                  'w-14 h-14 rounded-full border flex items-center justify-center',
                  solanaResult.status === 'completed'
                    ? 'bg-emerald-50 border-emerald-100 text-emerald-600 dark:bg-emerald-500/10'
                    : solanaResult.status === 'failed'
                      ? 'bg-red-50 border-red-100 text-red-600 dark:bg-red-500/10 dark:border-red-500/30'
                      : 'bg-purple-50 border-purple-100 text-[#9747FF] dark:bg-[#9747FF]/15 dark:border-[#9747FF]/30'
                )}
              >
                {solanaResult.status === 'completed' ? (
                  <CheckCircle2 className="w-8 h-8" />
                ) : solanaResult.status === 'failed' ? (
                  <AlertCircle className="w-8 h-8" />
                ) : (
                  <Clock className="w-8 h-8" />
                )}
              </div>
            </div>
            <div className="space-y-1" role="status" aria-live="polite">
              <h3 className="text-xl font-bold text-gray-900 tracking-tight dark:text-[#e7e9ea]" data-testid="solana-state">
                {solanaResult.status === 'completed'
                  ? 'Sent'
                  : solanaResult.status === 'failed'
                    ? 'Not sent'
                    : 'Sending…'}
              </h3>
              <p className="text-[14px] text-gray-600 max-w-sm mx-auto leading-relaxed dark:text-[#71767b]">
                {solanaResult.status === 'completed'
                  ? 'Confirmed on Solana.'
                  : solanaResult.status === 'failed'
                    ? `${solanaResult.failureReason || 'It did not go through.'} The money is back in your balance.`
                    : solanaResult.needsReview
                      ? "We're checking this transfer. The amount is held, not taken, until it's confirmed."
                      : 'Held until Solana confirms. You can close this.'}
              </p>
            </div>
            <div className="flex flex-col text-left text-[15px]">
              <div className="flex justify-between items-center gap-3 px-4 py-3">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Amount</span>
                <span className="font-semibold text-gray-900 dark:text-[#e7e9ea]">{formatUsdcNumber(solanaResult.amount)} USDC</span>
              </div>
              <div className="flex justify-between items-center gap-3 px-4 py-3">
                <span className="text-gray-500 font-medium shrink-0 dark:text-[#71767b]">To</span>
                <span className="font-mono text-[13px] text-gray-900 truncate dark:text-[#e7e9ea]" title={solanaResult.toAddress}>
                  {solanaResult.toAddress}
                </span>
              </div>
              <div className="flex justify-between items-center gap-3 px-4 py-3">
                <span className="text-gray-500 font-medium shrink-0 dark:text-[#71767b]">Transaction hash</span>
                {solanaResult.transactionHash ? (
                  <span className="flex items-center gap-1 min-w-0">
                    <span className="font-mono text-[13px] text-gray-900 truncate dark:text-[#e7e9ea]" data-testid="solana-hash" title={solanaResult.transactionHash}>
                      {solanaResult.transactionHash}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(solanaResult.transactionHash!, 'Hash')}
                      className="w-[36px] h-[36px] flex items-center justify-center text-gray-400 hover:text-gray-700 cursor-pointer shrink-0 dark:hover:text-[#e7e9ea]"
                      aria-label="Copy transaction hash"
                    >
                      {copiedField === 'Hash' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </span>
                ) : (
                  <span className="text-gray-500 text-right dark:text-[#71767b]">Not yet</span>
                )}
              </div>
              {solanaResult.reference && (
                <div className="flex justify-between items-center gap-3 px-4 py-3">
                  <span className="text-gray-500 font-medium shrink-0 dark:text-[#71767b]">Reference</span>
                  <span className="font-mono text-[13px] text-gray-900 truncate dark:text-[#e7e9ea]" title={solanaResult.reference}>
                    {solanaResult.reference}
                  </span>
                </div>
              )}
            </div>
            {solanaResult.explorerUrl && (
              <a
                href={solanaResult.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center min-h-[44px] px-3 text-[15px] font-semibold text-[#9747FF] hover:underline"
              >
                View on Solscan
              </a>
            )}
          </div>
        )}
      </div>

      {/* 3. Fixed Opaque Action Footer: Always visible above bottom navigation and safe areas */}
      {renderFooterActions() ? (
        <div className="shrink-0 bg-white dark:bg-black pt-2 pb-[max(env(safe-area-inset-bottom,0px),16px)]">
          {renderFooterActions()}
        </div>
      ) : (
        <div className="shrink-0 pb-[max(env(safe-area-inset-bottom,0px),16px)]" />
      )}
    </div>
  );

  // Responsive presentation: Mobile Bottom Sheet (Drawer) vs Desktop Modal (Dialog)
  if (isMobile) {
    return (
      <Dialog open={isOpen} onOpenChange={(open) => !open && handleModalClose()}>
        <DialogContent showCloseButton={false} onFocusOutside={(e) => e.preventDefault()} className={FULL_PAGE_SHEET}>
          <DialogTitle className="sr-only">Withdraw funds</DialogTitle>
          <DialogDescription className="sr-only">
            Withdraw from your MyArteLab wallet
          </DialogDescription>
          {content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleModalClose()}>
      <DialogContent
        showCloseButton={false}
        className="bg-white dark:bg-black text-gray-900 dark:text-[#e7e9ea] rounded-[24px] max-h-[85vh] sm:max-w-[440px] flex flex-col p-6 pb-0 border-0 shadow-xl focus:outline-none z-[150]"
      >
        <DialogTitle className="sr-only">Withdraw funds</DialogTitle>
        <DialogDescription className="sr-only">
          Withdraw from your MyArteLab wallet
        </DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
