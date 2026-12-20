import { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { walletService } from '@/lib/api';
import { useIsMobile } from '@/hooks/use-mobile';
import { ArrowLeft,
  AlertCircle,
  Copy,
  CheckCircle2,
  X,
  Landmark,
  Wallet,
} from 'lucide-react';
import { FULL_PAGE_SHEET, ResultView } from '@/components/booking/BookingScreen';
import { formatUsdcNumber } from '@/lib/walletDisplay';
import { Spinner } from '@/components/ui/spinner';
import { MethodRow } from './SheetParts';
import { toast } from '@/components/ui/sonner';

interface FundingCorridor {
  country: string;
  currencies: string[];
  continent?: string | null;
  channels: string[];
  defaultChannel: string;
  settlementTime?: Record<string, string>;
  payoutLimit?: Record<string, any>;
}

interface QuoteDetails {
  /** Present when the provider returned a fee; feeProvided is false when the values are placeholders. */
  fee?: { total: number; platform?: number; developer?: number; currency: string };
  feeProvided?: boolean;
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

interface DepositInstructions {
  accountNumber?: string | null;
  accountName?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  amount: number;
  currency: string;
  expiresAt?: string | null;
  instructions: string[];
}

interface ActiveFunding {
  reference: string;
  status: string;
  fiatAmount: number;
  fiatCurrency: string;
  quotedUsdcAmount: number;
  rate: number;
  channel: string;
  deposit: DepositInstructions;
}

interface AddFundsModalProps {
  isOpen: boolean;
  onClose: () => void;
  solanaAddress?: string | null;
  userCountry?: {
    countryCode: string;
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

type FundingStep =
  | 'select-method'
  | 'bank-amount'
  | 'bank-quote'
  | 'bank-instructions'
  | 'crypto-transfer'
  | 'processing';

export function AddFundsModal({
  isOpen,
  onClose,
  solanaAddress,
  userCountry,
  paymentCapabilities,
  onSuccess,
}: AddFundsModalProps) {
  const isMobile = useIsMobile();

  // Navigation state machine
  const [step, setStep] = useState<FundingStep>('select-method');

  // Corridors & Bank funding state
  const [corridors, setCorridors] = useState<FundingCorridor[]>([]);
  const [selectedCountry, setSelectedCountry] = useState<string>(
    userCountry?.countryCode || 'NG'
  );
  const [selectedCurrency, setSelectedCurrency] = useState<string>(
    userCountry?.defaultCurrency || 'NGN'
  );
  const [amount, setAmount] = useState<string>('10000');
  const [isLoadingCorridors, setIsLoadingCorridors] = useState<boolean>(false);
  const [isLoadingQuote, setIsLoadingQuote] = useState<boolean>(false);
  const [isInitiating, setIsInitiating] = useState<boolean>(false);
  const [quote, setQuote] = useState<QuoteDetails | null>(null);
  // One idempotency key per reviewed quote: retries of the same review reuse it, a new quote gets a new one.
  const fundingKeyRef = useRef<string | null>(null);
  const initiatingRef = useRef(false);
  const [activeFunding, setActiveFunding] = useState<ActiveFunding | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Mobile virtual keyboard & viewport recovery effect
  useEffect(() => {
    if (!isOpen) return;

    const resetViewport = () => {
      if (typeof window !== 'undefined') {
        if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
          window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        }
        // Clear any stale inline styles that might have been applied to drawer DOM elements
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

  // Crypto / Solana state
  const [solanaInstructions, setSolanaInstructions] = useState<{
    network: string;
    token: string;
    mint: string;
    decimals: number;
    recipientAddress: string;
    instructions: string[];
  } | null>(null);
  const [isLoadingSolana, setIsLoadingSolana] = useState<boolean>(false);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');

  const depositAddress = solanaInstructions?.recipientAddress || solanaAddress || '';

  // Generate high-contrast, clean QR code for deposit address
  useEffect(() => {
    if (depositAddress) {
      QRCode.toDataURL(depositAddress, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      })
        .then((url) => setQrCodeUrl(url))
        .catch((err) => {
          console.error('[AddFundsModal] QR generation failed:', err);
        });
    } else {
      setQrCodeUrl('');
    }
  }, [depositAddress]);

  // Initialize and load Solana instructions
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchSolanaInstructions = async () => {
      setIsLoadingSolana(true);
      try {
        const res = await walletService.getSolanaDepositInstructions();
        if (isMounted && res.data?.data) {
          setSolanaInstructions(res.data.data);
        }
      } catch (err: any) {
        if (isMounted) {
          console.warn('[AddFundsModal] Could not fetch Solana instructions:', err.message);
        }
      } finally {
        if (isMounted) {
          setIsLoadingSolana(false);
        }
      }
    };

    fetchSolanaInstructions();
    return () => {
      isMounted = false;
    };
  }, [isOpen]);

  // Load supported funding corridors
  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const fetchCorridors = async () => {
      setIsLoadingCorridors(true);
      try {
        const res = await walletService.getFundingOptions();
        const corridorsList = res.data?.data?.corridors || [];
        if (isMounted) {
          setCorridors(corridorsList);
          const targetCountry = userCountry?.countryCode || selectedCountry || 'NG';
          const match = corridorsList.find((c: FundingCorridor) => c.country === targetCountry);
          if (match && match.currencies?.length > 0) {
            setSelectedCountry(match.country);
            setSelectedCurrency(match.currencies[0]);
          }
        }
      } catch (err: any) {
        if (isMounted) {
          console.warn('[AddFundsModal] Could not fetch corridors:', err.message);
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

  // Clean reset function for transient funding session state
  const resetFundingSession = () => {
    setStep('select-method');
    setActiveFunding(null);
    setQuote(null);
    setErrorMessage(null);
    setIsLoadingQuote(false);
    setIsInitiating(false);
  };

  // Reset only when the sheet opens: a wallet refresh while it is open must not send the user back to step 1.
  useEffect(() => {
    if (isOpen) {
      resetFundingSession();
    }
  }, [isOpen]);

  // Check if bank transfer is supported for the user's country
  const currentCorridor = corridors.find((c) => c.country === selectedCountry);
  const isBankSupported =
    paymentCapabilities?.onramp?.supported !== false &&
    (!corridors.length || !!currentCorridor);

  const handleModalClose = () => {
    if (typeof window !== 'undefined') {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    resetFundingSession();
    onClose();
  };

  const copyToClipboard = async (text: string, fieldName: string) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopiedField(fieldName);
      toast.success(`${fieldName} copied to clipboard`);
      setTimeout(() => setCopiedField(null), 2500);
    } catch (err) {
      console.error('Clipboard copy failed:', err);
      toast.error(`Could not copy ${fieldName}. Please copy manually.`);
    }
  };

  // Step 1 -> Step 2: Get quote on Continue
  const handleFetchQuote = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a deposit amount greater than 0.');
      return;
    }

    setIsLoadingQuote(true);
    setErrorMessage(null);

    try {
      const res = await walletService.getQuote({
        amount: parsedAmount,
        country: selectedCountry,
        currency: selectedCurrency,
        channel: 'BANK',
      });

      const quoteData = res.data?.data;
      if (quoteData) {
        setQuote(quoteData);
        fundingKeyRef.current = `fund-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        setStep('bank-quote');
      } else {
        setErrorMessage("We couldn't get a quote right now. Please try again.");
      }
    } catch (err: any) {
      const errorMsg =
        err.response?.data?.error || err.message || "We couldn't get a quote right now. Please try again.";
      setErrorMessage(errorMsg);
    } finally {
      setIsLoadingQuote(false);
    }
  };

  // Step 2 -> Step 3: Initiate funding on Continue
  const handleInitiateFunding = async () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }

    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setErrorMessage('Please enter a valid deposit amount.');
      return;
    }

    if (initiatingRef.current) return;
    initiatingRef.current = true;
    setIsInitiating(true);
    setErrorMessage(null);

    try {
      const res = await walletService.initiateFunding({
        amount: parsedAmount,
        country: selectedCountry,
        currency: selectedCurrency,
        channel: quote?.channel || 'BANK',
        idempotencyKey: fundingKeyRef.current || undefined,
      });

      const fundingData = res.data?.data;
      if (fundingData) {
        setActiveFunding(fundingData);
        setStep('bank-instructions');
        toast.success('Payment instructions generated.');
      }
    } catch (err: any) {
      const errorMsg =
        err.response?.data?.error || err.message || "We couldn't generate payment instructions. Please try again.";
      setErrorMessage(`${errorMsg} Nothing has been charged. You can try again, and the same request will be reused.`);
    } finally {
      initiatingRef.current = false;
      setIsInitiating(false);
    }
  };

  // Primary action for bank instructions: I Have Paid
  const handleIHavePaid = () => {
    // The bank transfer is not confirmed yet: show it as processing. The provider
    // confirms it later and the balance and History update then.
    setStep('processing');
    if (onSuccess) onSuccess();
  };

  // Back action navigation
  const handleBack = () => {
    setErrorMessage(null);
    if (typeof window !== 'undefined') {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
    if (step === 'bank-amount' || step === 'crypto-transfer') {
      setStep('select-method');
    } else if (step === 'bank-quote') {
      setStep('bank-amount');
    } else if (step === 'bank-instructions') {
      setStep('bank-amount');
    }
  };

  const getHeaderTitle = () => {
    switch (step) {
      case 'select-method':
        return 'Add funds';
      case 'bank-amount':
        return 'Bank transfer';
      case 'bank-quote':
        return 'Confirm deposit';
      case 'bank-instructions':
        return 'Make the transfer';
      case 'crypto-transfer':
        return 'Add USDC';
      case 'processing':
        return '';
      default:
        return 'Add funds';
    }
  };

  // Render the persistent action footer for each step
  const renderFooterActions = () => {
    switch (step) {
      case 'select-method':
        return null;

      case 'bank-amount':
        return (
          <button
            type="button"
            onClick={handleFetchQuote}
            disabled={isLoadingQuote || !amount || parseFloat(amount) <= 0}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            {isLoadingQuote ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Getting quote...</span>
              </>
            ) : (
              <span>Continue</span>
            )}
          </button>
        );

      case 'bank-quote':
        return (
          <button
            type="button"
            onClick={handleInitiateFunding}
            disabled={isInitiating}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            {isInitiating ? (
              <>
                <Spinner size="sm" variant="white" />
                <span>Generating payment instructions...</span>
              </>
            ) : (
              <span>Proceed to payment</span>
            )}
          </button>
        );

      case 'bank-instructions':
        return (
          <button
            type="button"
            onClick={handleIHavePaid}
            className="w-full h-[52px] bg-[#9747FF] hover:bg-[#8535ed] text-white font-medium rounded-[12px] text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_15px_-3px_rgba(151,71,255,0.25)]"
          >
            I have sent the payment
          </button>
        );

      case 'crypto-transfer':
      case 'processing':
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
      {/* 1. Header Bar: Understated Back button, Title, Close button */}
      <div className="shrink-0 flex items-center justify-between pb-1 bg-white dark:bg-black">
        <div className="flex items-center gap-2">
          {step !== 'processing' && (isMobile || step !== 'select-method') && (
            <button
              type="button"
              onClick={step === 'select-method' ? handleModalClose : handleBack}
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

      {/* 2. Scrollable Body: Content scrolls freely while Header & Footer stay fixed */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-4 px-0.5">
        {/* Step 1: Choose Funding Method */}
        {step === 'select-method' && (
          <div className="space-y-3 pt-1">
            <MethodRow
              testId="method-bank"
              icon={<Landmark className="w-5 h-5" />}
              label="Bank transfer"
              badge={!isBankSupported ? (isLoadingCorridors ? 'Loading…' : 'Unavailable') : undefined}
              disabled={!isBankSupported}
              onClick={() => {
                setStep('bank-amount');
              }}
            />
            <MethodRow
              testId="method-crypto"
              icon={<Wallet className="w-5 h-5" />}
              label="USDC on Solana"
              onClick={() => {
                setStep('crypto-transfer');
              }}
            />
          </div>
        )}

        {/* Step 2: Bank Transfer Amount Input */}
        {step === 'bank-amount' && (
          <form onSubmit={handleFetchQuote} className="space-y-6">
            <div className="py-6 text-center bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 mb-2 dark:text-[#71767b]">
                Amount
              </p>
              <div className="inline-flex items-baseline justify-center">
                <span className="text-[28px] font-semibold text-gray-400 mr-1">
                  {getCurrencySymbol(selectedCurrency)}
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => {
                    const val = e.target.value.replace(/[^0-9.]/g, '');
                    setAmount(val);
                    setErrorMessage(null);
                  }}
                  onBlur={() => {
                    if (typeof window !== 'undefined') {
                      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
                    }
                  }}
                  placeholder="0.00"
                  className="text-[40px] sm:text-5xl font-bold tracking-tight text-gray-900 dark:text-[#e7e9ea] bg-transparent text-center focus:outline-none max-w-[240px] tabular-nums"
                  style={{ width: `${Math.max((amount || '').length, 4) + 0.5}ch` }}
                />
              </div>
              <p className="text-[14px] text-gray-500 mt-2 dark:text-[#71767b]">{selectedCurrency}</p>
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </form>
        )}

        {/* Step 3: Review Quote */}
        {step === 'bank-quote' && quote && (
          <div className="space-y-5">
            <div className="text-center py-4 bg-gray-50 dark:bg-[#16181c] rounded-[20px]">
              <p className="text-[14px] text-gray-500 dark:text-[#71767b]">
                You get
              </p>
              <p className="flex items-baseline justify-center gap-2 mt-1" data-testid="quote-receive">
                <span className="text-4xl font-bold text-gray-900 tracking-tight tabular-nums dark:text-[#e7e9ea]">
                  {formatUsdcNumber(quote.destination.amount)}
                </span>
                <span className="text-lg font-semibold text-[#9747FF]">USDC</span>
              </p>
              <p className="text-[13px] text-gray-500 mt-1.5 px-4 dark:text-[#71767b]">Credited once your payment is confirmed.</p>
            </div>

            <div className="px-4 py-2 bg-white dark:bg-transparent rounded-[16px] space-y-3 text-sm">
              <div className="flex justify-between items-center py-1" data-testid="quote-send">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">You send</span>
                <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  {quote.source.amount.toLocaleString()} {quote.source.currency}
                </span>
              </div>
              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Rate</span>
                <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  1 USDC ≈{' '}
                  {quote.rate.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                  {quote.source.currency}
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
              {quote.settlement && (
                <div className="flex justify-between items-center py-1 pt-2">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Arrives</span>
                  <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">{quote.settlement}</span>
                </div>
              )}
              {quote.expiry && !isNaN(new Date(quote.expiry).getTime()) && (
                <div className="flex justify-between items-center py-1 pt-2" data-testid="quote-expiry">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Valid until</span>
                  <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">
                    {new Date(quote.expiry).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center py-1 pt-2">
                <span className="text-gray-500 font-medium dark:text-[#71767b]">Method</span>
                <span className="text-sm sm:text-base font-semibold text-gray-900 dark:text-[#e7e9ea]">
                  {quote.channel === 'MOBILEMONEY' ? 'Mobile money' : 'Bank transfer'}
                </span>
              </div>
            </div>

            {errorMessage && (
              <div className="p-3 bg-red-50 border border-red-200/80 rounded-xl flex items-start gap-2 text-xs sm:text-sm text-red-700 dark:bg-red-500/10">
                <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
        )}

        {/* Step 4: Payment Instructions */}
        {step === 'bank-instructions' && activeFunding && (
          <div className="space-y-4">
            {/* Prominent Exact Amount & Instructions */}
            <div className="text-center space-y-1 mb-4">
              <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-gray-900 dark:text-[#e7e9ea]">
                {getCurrencySymbol(activeFunding.fiatCurrency)}
                {activeFunding.deposit.amount.toLocaleString()}{' '}
                <span className="text-lg sm:text-xl font-bold text-gray-500 dark:text-[#71767b]">
                  {activeFunding.fiatCurrency}
                </span>
              </h3>
              <p className="text-[15px] text-gray-600 dark:text-[#71767b]">
                Send this exact amount. You get {formatUsdcNumber(activeFunding.quotedUsdcAmount)} USDC.
              </p>
              <p className="text-[13px] text-amber-700 font-medium" data-testid="funding-status">
                Waiting for your payment
              </p>
            </div>

            {/* Recipient Details Card */}
            {activeFunding.deposit.accountNumber && (
              <div className="flex flex-col text-sm">
                {/* Bank Name */}
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Bank name</span>
                  <span className="text-gray-900 font-semibold text-right dark:text-[#e7e9ea]">
                    {activeFunding.deposit.bankName || 'Not provided'}
                  </span>
                </div>

                {/* Account Number */}
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Account number</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold text-gray-900 tracking-wider dark:text-[#e7e9ea]">
                      {activeFunding.deposit.accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(activeFunding.deposit.accountNumber!, 'Account Number')
                      }
                      className="h-[56px] px-2.5 text-[16px] text-[#9747FF] hover:bg-purple-50 rounded-[10px] flex items-center gap-1 font-semibold transition-colors cursor-pointer dark:hover:bg-[#9747FF]/15"
                      aria-label="Copy account number"
                    >
                      {copiedField === 'Account Number' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedField === 'Account Number' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                {/* Account Name */}
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Account name</span>
                  <span className="text-gray-900 font-semibold text-right truncate max-w-[180px] sm:max-w-[240px] dark:text-[#e7e9ea]">
                    {activeFunding.deposit.accountName || 'Not provided'}
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-col text-sm">
              {activeFunding.deposit.expiresAt && !isNaN(new Date(activeFunding.deposit.expiresAt).getTime()) && (
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="text-gray-500 font-medium dark:text-[#71767b]">Pay before</span>
                  <span className="text-gray-900 font-semibold text-right dark:text-[#e7e9ea]">
                    {new Date(activeFunding.deposit.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="text-gray-500 font-medium shrink-0 dark:text-[#71767b]">Reference</span>
                <span className="flex items-center gap-1 min-w-0">
                  <span className="font-mono text-[13px] text-gray-900 truncate dark:text-[#e7e9ea]" data-testid="funding-reference" title={activeFunding.reference}>
                    {activeFunding.reference}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(activeFunding.reference, 'Reference')}
                    className="min-h-[40px] px-2 text-[14px] text-[#9747FF] hover:bg-purple-50 rounded-[10px] font-semibold cursor-pointer shrink-0 dark:hover:bg-[#9747FF]/15"
                    aria-label="Copy reference"
                  >
                    {copiedField === 'Reference' ? 'Copied' : 'Copy'}
                  </button>
                </span>
              </div>
            </div>

            {activeFunding.deposit.instructions && activeFunding.deposit.instructions.length > 0 && (
              <div className="rounded-2xl bg-gray-50 px-4 py-3 text-[13px] text-gray-700 dark:bg-[#16181c] dark:text-[#e7e9ea]">
                <p className="font-semibold text-gray-900 mb-1 dark:text-[#e7e9ea]">Notes</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {activeFunding.deposit.instructions.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {step === 'processing' && (
          <div className="min-h-full flex items-center justify-center py-10" data-testid="funding-processing">
            <ResultView tone="waiting" title="Processing" />
          </div>
        )}

        {/* Step 5: Direct Solana Crypto Deposit (Clean, Minimalist Fintech UI) */}
        {step === 'crypto-transfer' && (
          <div className="flex flex-col items-center text-center space-y-4 py-1">
            {/* 3. Short network warning or deposit instruction */}
            <p className="text-[15px] text-gray-600 dark:text-[#e7e9ea]">
              Send only <strong className="font-semibold text-gray-900 dark:text-[#e7e9ea]">USDC on Solana</strong>. Minimum 1 USDC.
            </p>

            {/* 4. Large, centered QR code */}
            <div className="bg-white p-3.5 rounded-[20px] border border-gray-100 flex items-center justify-center dark:bg-black dark:border-[#2f3336]">
              {isLoadingSolana ? (
                <div className="w-[180px] h-[180px] sm:w-[200px] sm:h-[200px] flex items-center justify-center">
                  <Spinner size="md" variant="primary" />
                </div>
              ) : qrCodeUrl ? (
                <img
                  src={qrCodeUrl}
                  alt="USDC Solana Deposit QR Code"
                  className="w-[180px] h-[180px] sm:w-[200px] sm:h-[200px] object-contain rounded-lg"
                />
              ) : (
                <div className="w-[180px] h-[180px] sm:w-[200px] sm:h-[200px] flex items-center justify-center px-4 text-[14px] text-gray-500 dark:text-[#71767b]" role="status">
                  Couldn't load your address. Close and try again.
                </div>
              )}
            </div>

            {/* 5. Actual deposit wallet address in a readable, copyable format */}
            <div className="w-full">
              <div className="p-2.5 pl-4 bg-gray-50 dark:bg-[#16181c] rounded-[16px] flex items-center justify-between gap-2">
                <span className="font-mono text-xs sm:text-sm font-semibold text-gray-900 truncate select-all text-left dark:text-[#e7e9ea]">
                  {depositAddress || (isLoadingSolana ? 'Loading address…' : '—')}
                </span>
                <button
                  type="button"
                  onClick={() => copyToClipboard(depositAddress, 'Deposit Address')}
                  disabled={!depositAddress}
                  className="h-[44px] px-4 shrink-0 text-[15px] bg-white border border-gray-200 text-gray-900 hover:bg-gray-100 rounded-[12px] flex items-center gap-1.5 font-medium transition-colors cursor-pointer disabled:opacity-50 dark:bg-black dark:border-[#2f3336] dark:text-[#e7e9ea] dark:hover:bg-[#16181c]"
                  aria-label="Copy deposit address"
                >
                  {copiedField === 'Deposit Address' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-gray-500 dark:text-[#71767b]" />
                  )}
                  <span>{copiedField === 'Deposit Address' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>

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
          <DialogTitle className="sr-only">Add funds</DialogTitle>
          <DialogDescription className="sr-only">
            Fund your MyArteLab wallet balance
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
        <DialogTitle className="sr-only">Add funds</DialogTitle>
        <DialogDescription className="sr-only">
          Fund your MyArteLab wallet balance
        </DialogDescription>
        {content}
      </DialogContent>
    </Dialog>
  );
}
