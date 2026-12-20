import React, { useState, useRef } from 'react';
import { Add, DocumentUpload, Trash } from 'iconsax-reactjs';
import { X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { getAvatarUrl } from '@/lib/imageUrl';
import { VerifiedBadge } from '@/components/shared/VerifiedBadge';
import { bookingWorkflowService } from '@/lib/bookingWorkflow';
import { uploadService } from '@/lib/api';
import { Spinner } from '@/components/ui/spinner';
import { ActionScreen, ErrorLine, ResultView } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/booking/bookingStyles';

interface Creator {
  id: string;
  name: string;
  avatar?: string;
  category?: string | string[];
  isVerified?: boolean;
}

interface DeliverableDraft {
  title: string;
  format: string;
  description: string;
}

interface ReferenceFile {
  name: string;
  size: number;
  previewUrl: string;
  url?: string;
}

interface NewBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  creator: Creator;
  onSuccess?: () => void;
}

const DELIVERABLE_FORMATS = [
  'Design Source (Figma / Sketch)',
  'Vector Asset (.SVG / .EPS / .AI)',
  'High-Res Image (.PNG / .JPG)',
  'Document / Presentation (.PDF / .DOCX)',
  'Video / Animation (.MP4 / .MOV)',
  'Audio / Voiceover (.MP3 / .WAV)',
  'Code / Repository (.ZIP / GitHub)',
  'Other / Custom',
];

export function NewBookingModal({ isOpen, onClose, creator, onSuccess }: NewBookingModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Stepper state (1: Scope & Deliverables, 2: Timeline & Budget, 3: Review & Confirm)
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  // Form state
  const [form, setForm] = useState({
    serviceTitle: '',
    serviceDescription: '',
    category: Array.isArray(creator.category) ? creator.category[0] : creator.category || 'Creative Design',
    amount: '',
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    notes: '',
  });

  // Dynamic deliverables builder
  const [deliverables, setDeliverables] = useState<DeliverableDraft[]>([
    { title: '', format: 'Design Source (Figma / Sketch)', description: '' },
  ]);

  // Reference files/images
  const [referenceFiles, setReferenceFiles] = useState<ReferenceFile[]>([]);

  const resetForm = () => {
    setCurrentStep(1);
    setForm({
      serviceTitle: '',
      serviceDescription: '',
      category: Array.isArray(creator.category) ? creator.category[0] : creator.category || 'Creative Design',
      amount: '',
      startDate: new Date().toISOString().split('T')[0],
      endDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      notes: '',
    });
    setDeliverables([{ title: '', format: 'Design Source (Figma / Sketch)', description: '' }]);
    setReferenceFiles([]);
    setError('');
    setSent(false);
  };

  const handleClose = () => {
    if (!isLoading) {
      resetForm();
      onClose();
    }
  };

  // Add / remove deliverable requirement
  const handleAddDeliverable = () => {
    setDeliverables([
      ...deliverables,
      { title: '', format: 'High-Res Image (.PNG / .JPG)', description: '' },
    ]);
  };

  const handleRemoveDeliverable = (index: number) => {
    if (deliverables.length === 1) {
      setDeliverables([{ title: '', format: 'Design Source (Figma / Sketch)', description: '' }]);
      return;
    }
    setDeliverables(deliverables.filter((_, i) => i !== index));
  };

  const handleDeliverableChange = (index: number, field: keyof DeliverableDraft, value: string) => {
    const updated = [...deliverables];
    updated[index][field] = value;
    setDeliverables(updated);
  };

  // File upload handler
  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    const newRefs: ReferenceFile[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const previewUrl = URL.createObjectURL(file);

      try {
        // Try uploading to backend
        const res = await uploadService.uploadImage(file);
        const uploadedUrl = res.data?.data?.url || res.data?.url || previewUrl;
        newRefs.push({
          name: file.name,
          size: file.size,
          previewUrl: uploadedUrl,
          url: uploadedUrl,
        });
      } catch {
        // Fallback to local preview
        newRefs.push({
          name: file.name,
          size: file.size,
          previewUrl,
          url: previewUrl,
        });
      }
    }

    setReferenceFiles((prev) => [...prev, ...newRefs]);
    setIsUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveFile = (index: number) => {
    setReferenceFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Financial calculations
  const parsedAmount = parseFloat(form.amount) || 0;

  // Checks before moving on; the message shows on the screen, under the fields.
  const handleNextStep = () => {
    setError('');
    if (currentStep === 1) {
      if (!form.serviceTitle.trim()) return setError('Add a project title.');
      if (!form.serviceDescription.trim()) return setError('Add a short brief.');
      if (!deliverables.some((d) => d.title.trim())) return setError('Add at least one deliverable.');
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!form.amount || parsedAmount < 1) return setError('Budget must be at least 1 USDC.');
      if (!form.endDate) return setError('Choose a completion date.');
      if (new Date(form.endDate) < new Date(form.startDate)) return setError("End date can't be before the start date.");
      setCurrentStep(3);
    }
  };

  const handleBack = () => {
    setError('');
    if (currentStep === 1) handleClose();
    else setCurrentStep((s) => (s - 1) as 1 | 2 | 3);
  };

  const handleSubmitBooking = async () => {
    const validDeliverables = deliverables
      .filter((d) => d.title.trim().length > 0)
      .map((d) => ({ title: d.title.trim(), format: d.format, description: d.description.trim() }));
    const attachmentUrls = referenceFiles.map((f) => f.url || f.previewUrl);

    try {
      setIsLoading(true);
      setError('');
      await bookingWorkflowService.createBooking({
        creatorId: creator.id,
        serviceTitle: form.serviceTitle.trim(),
        serviceDescription: form.serviceDescription.trim(),
        category: form.category,
        amount: parsedAmount,
        currency: 'USDC',
        startDate: new Date(form.startDate).toISOString(),
        endDate: new Date(form.endDate).toISOString(),
        expectedDeliverables: validDeliverables,
        attachments: attachmentUrls,
        metadata: { notes: form.notes.trim() },
      });
      setSent(true);
    } catch (err) {
      const e = err as { response?: { data?: { error?: string; message?: string } } };
      setError(e.response?.data?.error || e.response?.data?.message || "Couldn't send the request. Try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const finish = () => {
    resetForm();
    onClose();
    onSuccess?.();
    window.location.href = '/bookings';
  };

  const firstName = (creator.name || 'the creator').split(' ')[0];
  const label = 'mb-2 block text-[15px] font-medium text-[#111827] dark:text-[#e7e9ea]';
  const hint = 'text-[14px] text-gray-500 dark:text-[#71767b]';
  const validDeliverables = deliverables.filter((d) => d.title.trim().length > 0);
  const fmtDate = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  const who = (
    <div className="flex items-center gap-3">
      <span className="w-11 h-11 rounded-full overflow-hidden bg-purple-50 dark:bg-purple-950/40 text-[#9747FF] flex items-center justify-center font-semibold shrink-0">
        {creator.avatar ? <img src={getAvatarUrl(creator.avatar)} alt="" className="w-full h-full object-cover" /> : (creator.name || 'C')[0]?.toUpperCase()}
      </span>
      <div className="min-w-0">
        <p className="flex items-center gap-1 text-[16px] font-semibold text-[#111827] dark:text-[#e7e9ea]">
          <span className="truncate">{creator.name}</span>
          {creator.isVerified && <VerifiedBadge size="sm" showTooltip={false} />}
        </p>
        <p className={hint}>Step {currentStep} of 3</p>
      </div>
    </div>
  );

  const step1 = (
    <div className="flex flex-col gap-6">
      <div>
        <label htmlFor="serviceTitle" className={label}>Project title</label>
        <Input id="serviceTitle" variant="line" placeholder="e.g. Brand identity" value={form.serviceTitle} onChange={(e) => setForm({ ...form, serviceTitle: e.target.value })} />
      </div>
      <div>
        <label htmlFor="category" className={label}>Category</label>
        <Input id="category" variant="line" placeholder="e.g. Photography" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} />
      </div>
      <div>
        <label htmlFor="serviceDescription" className={label}>Brief</label>
        <Textarea id="serviceDescription" variant="line" rows={4} placeholder="What you need, the style, any references" value={form.serviceDescription} onChange={(e) => setForm({ ...form, serviceDescription: e.target.value })} className="resize-none" />
      </div>
      <div>
        <p className={label}>Deliverables</p>
        <div className="flex flex-col gap-5">
          {deliverables.map((item, index) => (
            <div key={index} className="flex flex-col gap-2" data-testid="deliverable">
              <div className="flex items-center gap-2">
                <Input variant="line" aria-label={`Deliverable ${index + 1}`} placeholder={`Deliverable ${index + 1}, e.g. Logo files`} value={item.title} onChange={(e) => handleDeliverableChange(index, 'title', e.target.value)} />
                {deliverables.length > 1 && (
                  <button type="button" onClick={() => handleRemoveDeliverable(index)} aria-label={`Remove deliverable ${index + 1}`} className="w-11 h-11 shrink-0 rounded-full inline-flex items-center justify-center text-gray-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer dark:text-[#71767b]">
                    <Trash size={20} color="currentColor" variant="Linear" />
                  </button>
                )}
              </div>
              <select
                aria-label={`Format of deliverable ${index + 1}`}
                value={item.format}
                onChange={(e) => handleDeliverableChange(index, 'format', e.target.value)}
                className="w-full h-[52px] px-4 rounded-[14px] bg-black/[0.04] dark:bg-[#202327] border-0 text-[16px] text-[#111827] dark:text-[#e7e9ea] outline-none focus:outline-none cursor-pointer"
              >
                {DELIVERABLE_FORMATS.map((fmt) => (
                  <option key={fmt} value={fmt}>{fmt}</option>
                ))}
              </select>
              <Input variant="line" aria-label={`Notes for deliverable ${index + 1}`} placeholder="Requirements (optional)" value={item.description} onChange={(e) => handleDeliverableChange(index, 'description', e.target.value)} />
            </div>
          ))}
        </div>
        <button type="button" onClick={handleAddDeliverable} className="mt-3 h-[44px] inline-flex items-center gap-2 text-[15px] font-medium text-[#9747FF] cursor-pointer">
          <Add size={20} color="currentColor" variant="Linear" />
          Add deliverable
        </button>
      </div>
    </div>
  );

  const step2 = (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="startDate" className={label}>Start</label>
          <Input id="startDate" type="date" variant="line" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
        </div>
        <div>
          <label htmlFor="endDate" className={label}>Finish by</label>
          <Input id="endDate" type="date" variant="line" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
        </div>
      </div>
      <div>
        <label htmlFor="amount" className={label}>Budget</label>
        <div className="relative">
          <Input id="amount" type="number" inputMode="decimal" min="1" step="1" variant="line" placeholder="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="pr-20 text-[20px] font-semibold" />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[15px] font-medium text-gray-500 dark:text-[#71767b]">USDC</span>
        </div>
      </div>
      <div>
        <p className={label}>References <span className="font-normal text-gray-500 dark:text-[#71767b]">(optional)</span></p>
        <input type="file" ref={fileInputRef} multiple accept="image/*,.pdf,.zip" onChange={handleFilesSelected} className="hidden" />
        {referenceFiles.length > 0 && (
          <div className="mb-3 flex gap-2.5 overflow-x-auto no-scrollbar">
            {referenceFiles.map((file, idx) => (
              <div key={idx} className="relative w-[76px] h-[76px] shrink-0 rounded-[14px] overflow-hidden bg-black/[0.04] dark:bg-[#202327]">
                <img src={file.previewUrl} alt={file.name} className="w-full h-full object-cover" onError={(e) => ((e.target as HTMLElement).style.display = 'none')} />
                <button type="button" onClick={() => handleRemoveFile(idx)} aria-label={`Remove ${file.name}`} className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <button type="button" onClick={() => fileInputRef.current?.click()} disabled={isUploading} className="h-[44px] inline-flex items-center gap-2 text-[15px] font-medium text-[#9747FF] cursor-pointer disabled:opacity-50">
          {isUploading ? <Spinner size="sm" variant="primary" /> : <DocumentUpload size={20} color="currentColor" variant="Linear" />}
          {isUploading ? 'Uploading' : 'Add files'}
        </button>
      </div>
      <div>
        <label htmlFor="notes" className={label}>Notes <span className="font-normal text-gray-500 dark:text-[#71767b]">(optional)</span></label>
        <Textarea id="notes" variant="line" rows={3} placeholder="Anything else they should know" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="resize-none" />
      </div>
    </div>
  );

  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-start justify-between gap-6 text-[15px]">
      <span className="text-gray-500 dark:text-[#71767b] shrink-0">{k}</span>
      <span className="text-right text-[#111827] dark:text-[#e7e9ea] font-medium min-w-0 break-words">{v}</span>
    </div>
  );

  const step3 = (
    <div className="flex flex-col gap-7">
      <div>
        <p className="text-[18px] font-semibold text-[#111827] dark:text-[#e7e9ea]">{form.serviceTitle}</p>
        <p className="mt-2 text-[15px] leading-relaxed text-gray-600 dark:text-[#e7e9ea] whitespace-pre-wrap">{form.serviceDescription}</p>
      </div>
      <div className="flex flex-col gap-4">
        {row('Budget', `${parsedAmount} USDC`)}
        {row('Start', fmtDate(form.startDate))}
        {row('Finish by', fmtDate(form.endDate))}
        {row('Category', form.category)}
      </div>
      <div>
        <p className="text-[15px] text-gray-500 dark:text-[#71767b]">Deliverables</p>
        <ul className="mt-3 flex flex-col gap-3">
          {validDeliverables.map((d, i) => (
            <li key={i} className="text-[15px]">
              <p className="font-medium text-[#111827] dark:text-[#e7e9ea]">{d.title}</p>
              <p className="text-gray-500 dark:text-[#71767b]">{d.format}{d.description ? ` · ${d.description}` : ''}</p>
            </li>
          ))}
        </ul>
      </div>
      {referenceFiles.length > 0 && (
        <div className="flex gap-2.5 overflow-x-auto no-scrollbar">
          {referenceFiles.map((f, i) => (
            <img key={i} src={f.previewUrl} alt={f.name} className="w-[64px] h-[64px] shrink-0 rounded-[12px] object-cover bg-black/[0.04] dark:bg-[#202327]" />
          ))}
        </div>
      )}
      {form.notes && row('Notes', form.notes)}
      <p className={hint}>{firstName} reviews your request first. If they accept, you fund the project into escrow before work starts.</p>
    </div>
  );

  if (sent) {
    return (
      <ActionScreen open={isOpen} onClose={finish} title="" center testId="booking-sent" footer={<button type="button" onClick={finish} className={PRIMARY_BUTTON}>Done</button>}>
        <ResultView tone="waiting" title="Request sent" line={`${firstName} will reply soon. Nothing is paid until they accept.`} />
      </ActionScreen>
    );
  }

  return (
    <ActionScreen
      open={isOpen}
      onClose={handleBack}
      title={`Book ${firstName}`}
      busy={isLoading}
      testId="new-booking"
      footer={
        currentStep < 3 ? (
          <button type="button" onClick={handleNextStep} className={PRIMARY_BUTTON}>Continue</button>
        ) : (
          <>
            <button type="button" onClick={handleSubmitBooking} disabled={isLoading} className={PRIMARY_BUTTON}>
              {isLoading ? <Spinner size="sm" variant="white" /> : 'Send request'}
            </button>
            <button type="button" onClick={() => setCurrentStep(2)} disabled={isLoading} className={SECONDARY_BUTTON}>Edit</button>
          </>
        )
      }
    >
      {who}
      <div className="mt-7">{currentStep === 1 ? step1 : currentStep === 2 ? step2 : step3}</div>
      {error && <ErrorLine>{error}</ErrorLine>}
    </ActionScreen>
  );
}
