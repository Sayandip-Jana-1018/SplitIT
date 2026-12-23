'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
    Camera,
    Check,
    FileText,
    ImagePlus,
    Images,
    RotateCcw,
    ScanLine,
    ShieldCheck,
    Sparkles,
    Users,
    X,
    Zap,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { PaymentTag } from '@/components/ui/Icons';
import { IconTile, ListGroup, ListRow, Notice, Progress, Segmented, Spinner, Tag } from '@/components/ui/kit';
import { useToast } from '@/components/ui/Toast';
import SplitByItems from '@/components/features/SplitByItems';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { useIsClient, useMediaQuery } from '@/hooks/useMediaQuery';
import { readOnDevice, readWithAi } from '@/lib/billScan';
import type { ReceiptScan } from '@/lib/contract/v1';
import { dataUrlOf, readyPhoto } from '@/lib/photo';
import { uploadReceipt } from '@/lib/receiptUpload';
import type { ParsedTransaction } from '@/lib/transactionParser';
import { cn, formatCurrency } from '@/lib/utils';
import styles from './scan.module.css';

type ScanState = 'idle' | 'loading' | 'result' | 'error';
type ScanMode = 'basic' | 'advanced';

/** What was read, and by whom. `because` says why this phone read it when the AI was asked. */
type Reading =
    | { by: 'ai'; scan: ReceiptScan }
    | { by: 'device'; parsed: ParsedTransaction; because: string | null };

/** An iPhone's largest photos are about this big; they are shrunk before anything else happens to them. */
const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const MODE_KEY = 'SplitX-scan-mode';
/** After this long, waiting for the AI offers reading the bill here instead. */
const SLOW_MS = 8_000;

const STEPS = [
    { Icon: Camera, title: 'Snap', text: 'Photo or screenshot' },
    { Icon: Sparkles, title: 'Read', text: 'We pull out the details' },
    { Icon: Check, title: 'Save', text: 'Review, split, done' },
];

const fade = {
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -10 },
    transition: { duration: 0.22 },
};

const confidenceTone = (value: number) => (value >= 0.7 ? 'success' : value >= 0.4 ? 'warning' : 'danger');
const confidenceLabel = (value: number) => (value >= 0.7 ? 'High' : value >= 0.4 ? 'Medium' : 'Low');

export default function ScanReceiptPage() {
    return (
        <Suspense>
            <ScanReceipt />
        </Suspense>
    );
}

function ScanReceipt() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const groupId = searchParams.get('groupId');
    const { toast } = useToast();
    const isClient = useIsClient();

    const cameraInputRef = useRef<HTMLInputElement>(null);
    const galleryInputRef = useRef<HTMLInputElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    /** The photo as it was picked, and as it is read (lib/photo.ts). Kept for trying again and for the receipt. */
    const fileRef = useRef<File | null>(null);
    const photoRef = useRef<File | null>(null);
    /** The scan under way. A newer one, or leaving, lets it go. */
    const scanRef = useRef<AbortController | null>(null);

    const [mode, setMode] = useState<ScanMode>('advanced');
    const [state, setState] = useState<ScanState>('idle');
    const [readingBy, setReadingBy] = useState<'ai' | 'device'>('ai');
    const [slow, setSlow] = useState(false);
    const [progress, setProgress] = useState(0);
    const [preview, setPreview] = useState<string | null>(null);
    const [reading, setReading] = useState<Reading | null>(null);
    const [errorMsg, setErrorMsg] = useState('');
    const [saving, setSaving] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const [splitOpen, setSplitOpen] = useState(false);
    const [dragging, setDragging] = useState(false);
    /** A finger means a phone, whose own camera app focuses, lights and sharpens better than a page can. */
    const touch = useMediaQuery('(pointer: coarse)');

    // The way of reading picked last time.
    useEffect(() => {
        const timer = window.setTimeout(() => {
            try {
                if (window.localStorage.getItem(MODE_KEY) === 'basic') setMode('basic');
            } catch { /* storage is off: the AI it is */ }
        }, 0);
        return () => window.clearTimeout(timer);
    }, []);

    const chooseMode = (next: ScanMode) => {
        setMode(next);
        try {
            window.localStorage.setItem(MODE_KEY, next);
        } catch { /* storage is off: it lasts this visit */ }
    };

    const stopStream = useCallback(() => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
    }, []);

    // Release the camera and the scan if the user navigates away mid-scan.
    useEffect(() => () => {
        stopStream();
        scanRef.current?.abort();
    }, [stopStream]);

    useEffect(() => {
        if (state !== 'loading' || readingBy !== 'ai') return;
        const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
        return () => {
            window.clearTimeout(timer);
            setSlow(false);
        };
    }, [state, readingBy]);

    // Attach the live stream once the viewfinder has mounted.
    useEffect(() => {
        const video = videoRef.current;
        if (!cameraOpen || !video || !streamRef.current) return;
        video.srcObject = streamRef.current;
        video.play().catch(() => { /* autoplay blocked — the user can still capture */ });
    }, [cameraOpen]);

    const fail = (message: string) => {
        setErrorMsg(message);
        setState('error');
    };

    /** Reads the photo here. `because` is why the AI didn't; `error` what to say if this finds nothing either. */
    const readHere = async (scan: AbortController, because: string | null, error: string) => {
        setReadingBy('device');
        setProgress(0);
        setState('loading');
        let parsed: ParsedTransaction | null = null;
        try {
            parsed = photoRef.current ? await readOnDevice(photoRef.current, (percent) => { if (!scan.signal.aborted) setProgress(percent); }) : null;
        } catch (cause) {
            console.error('On-device reading failed:', cause);
        }
        if (scan.signal.aborted) return;
        // Standing in for the AI, a reading without an amount is no help: its own answer is.
        if (!parsed || (because && !parsed.amount)) return fail(error);
        setReading({ by: 'device', parsed, because });
        setState('result');
    };

    /** Reads the photo that was picked: by the AI, with this phone as its stand-in, or only here. */
    const read = async (by: 'ai' | 'device', because: string | null = null) => {
        scanRef.current?.abort();
        const scan = new AbortController();
        scanRef.current = scan;
        setReading(null);
        setReadingBy(by);
        setProgress(0);
        setState('loading');

        const file = fileRef.current;
        if (!file) return reset();
        photoRef.current ??= await readyPhoto(file);
        if (scan.signal.aborted) return;
        const photo = photoRef.current;
        if (!photo) return fail('This browser can’t open that photo. Take a new one, or pick a screenshot of it.');
        const image = await dataUrlOf(photo).catch(() => null);
        if (scan.signal.aborted) return;
        if (!image) return fail('Couldn’t open that image. Try another.');
        setPreview(image);

        if (by === 'device') return readHere(scan, because, 'We couldn’t find an amount. Try the AI scan, or a sharper photo in better light.');
        const answer = await readWithAi(image, scan.signal);
        if (scan.signal.aborted) return;
        if (!answer.ok) return readHere(scan, answer.because, answer.error);
        setReading({ by: 'ai', scan: answer.scan });
        setState('result');
    };

    const handleFile = async (file: File) => {
        // Some phones hand a photo over without saying what it is: opening it is the real test.
        if (file.type && !file.type.startsWith('image/')) {
            fail('Pick an image file — a photo or a screenshot.');
            return;
        }
        if (file.size > MAX_IMAGE_BYTES) {
            fail('That image is too large. Try a smaller one.');
            return;
        }
        fileRef.current = file;
        photoRef.current = null;
        setPreview(null);
        await read(mode === 'advanced' ? 'ai' : 'device');
    };

    const onInputChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void handleFile(file);
    };

    const openCamera = async () => {
        if (touch || !navigator.mediaDevices?.getUserMedia) {
            cameraInputRef.current?.click();
            return;
        }
        try {
            streamRef.current = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 2560 }, height: { ideal: 1440 } },
            });
            setCameraOpen(true);
        } catch {
            // Permission denied or no camera — fall back to the system picker.
            cameraInputRef.current?.click();
        }
    };

    const closeCamera = () => {
        stopStream();
        setCameraOpen(false);
    };
    const cameraRef = useDialogFocus(cameraOpen, closeCamera);

    const captureFrame = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || !video.videoWidth) return;
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d')?.drawImage(video, 0, 0);
        canvas.toBlob((blob) => {
            if (!blob) return;
            closeCamera();
            void handleFile(new File([blob], 'camera-capture.jpg', { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.92);
    };

    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files?.[0];
        if (file) void handleFile(file);
    };

    const reset = () => {
        scanRef.current?.abort();
        setState('idle');
        setProgress(0);
        setReading(null);
        setPreview(null);
        setErrorMsg('');
        fileRef.current = null;
        photoRef.current = null;
    };

    const uploadCurrentReceipt = async () => {
        const photo = photoRef.current;
        if (!photo) return null;
        return uploadReceipt(photo);
    };

    const goToComposer = (params: URLSearchParams) => {
        params.set('source', 'scan');
        if (groupId && !params.has('groupId')) params.set('groupId', groupId);
        router.push(`/transactions/new?${params.toString()}`);
    };

    const ai = reading?.by === 'ai' ? reading.scan : null;
    const parsed = reading?.by === 'device' ? reading.parsed : null;

    // SplitIT keeps every group in rupees. A bill in another currency carries over without its
    // amount, for the person to type what they paid in ₹, unless they say it is in rupees after all.
    const billCurrency = ai?.currency ?? parsed?.currency ?? 'INR';
    const inRupees = billCurrency === 'INR';
    const readAsRupees = () => setReading((current) => {
        if (!current) return current;
        return current.by === 'ai'
            ? { ...current, scan: { ...current.scan, currency: 'INR' } }
            : { ...current, parsed: { ...current.parsed, currency: 'INR', currencyUnsure: false } };
    });

    const addAsExpense = async () => {
        setSaving(true);
        const receiptUrl = await uploadCurrentReceipt();
        if (!receiptUrl && photoRef.current) {
            toast('The photo couldn’t be saved, but the details carry over', 'info');
        }
        const params = new URLSearchParams();
        if (receiptUrl) params.set('receiptUrl', receiptUrl);
        const amount = ai?.total ?? parsed?.amount;
        const merchant = ai?.merchant ?? parsed?.merchant;
        if (amount && inRupees) params.set('amount', String(amount / 100));
        if (merchant) params.set('title', merchant);
        if (ai?.category) params.set('category', ai.category);
        if (parsed?.method) params.set('method', parsed.method);
        goToComposer(params);
    };

    const confidence = ai?.confidence ?? parsed?.confidence ?? 0;

    return (
        <div className={styles.page}>
            <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" hidden onChange={onInputChange} />
            <input ref={galleryInputRef} type="file" accept="image/*" hidden onChange={onInputChange} />

            <AnimatePresence mode="wait" initial={false}>
                {/* ── Pick ── */}
                {state === 'idle' && (
                    <motion.div key="idle" className={styles.stack} {...fade}>
                        <Segmented<ScanMode>
                            ariaLabel="Scan mode"
                            value={mode}
                            onChange={chooseMode}
                            options={[
                                { value: 'advanced', label: <span className={styles.modeLabel}><Sparkles size={14} />AI scan</span> },
                                { value: 'basic', label: <span className={styles.modeLabel}><Zap size={14} />On-device</span> },
                            ]}
                        />

                        <motion.button
                            type="button"
                            className={cn(styles.dropzone, dragging && styles.dropzoneActive)}
                            onClick={openCamera}
                            onDragOver={(event) => {
                                event.preventDefault();
                                setDragging(true);
                            }}
                            onDragLeave={() => setDragging(false)}
                            onDrop={onDrop}
                            whileTap={{ scale: 0.985 }}
                        >
                            <span className={styles.corners} aria-hidden="true" />
                            <motion.span
                                className={styles.dropIcon}
                                animate={{ y: [0, -6, 0] }}
                                transition={{ repeat: Infinity, duration: 2.6, ease: 'easeInOut' }}
                            >
                                <ScanLine size={30} />
                            </motion.span>
                            <span className={styles.dropTitle}>Scan a bill or payment screenshot</span>
                            <span className={styles.dropText}>
                                {mode === 'basic'
                                    ? 'Reads the amount, merchant and UPI reference — right on your phone.'
                                    : 'Reads every item and tax, so you can split line by line.'}
                            </span>
                            <span className={styles.dropHint}>GPay · PhonePe · Paytm · bank SMS · restaurant bills</span>
                        </motion.button>

                        <div className={styles.twoUp}>
                            <Button size="lg" leftIcon={<Camera size={18} />} onClick={openCamera}>Camera</Button>
                            <Button size="lg" variant="secondary" leftIcon={<ImagePlus size={18} />} onClick={() => galleryInputRef.current?.click()}>
                                Gallery
                            </Button>
                        </div>

                        <ol className={styles.steps}>
                            {STEPS.map((step, index) => (
                                <li key={step.title} className={styles.step} data-glass="thin">
                                    <span className={styles.stepIcon}><step.Icon size={16} /></span>
                                    <span className={styles.stepText}>
                                        <strong>{index + 1}. {step.title}</strong>
                                        {step.text}
                                    </span>
                                </li>
                            ))}
                        </ol>

                        <ListGroup>
                            <ListRow
                                href="/transactions/receipts"
                                leading={<IconTile tone="neutral"><Images size={18} /></IconTile>}
                                title="Saved receipts"
                                subtitle="Every bill you’ve scanned, in one gallery"
                                chevron
                            />
                        </ListGroup>

                        <p className={styles.privacy}>
                            <ShieldCheck size={13} />
                            {mode === 'basic'
                                ? 'On-device mode reads the photo here. It’s uploaded only when you go on to add the expense.'
                                : 'AI scan sends the photo to Google’s AI to read. On-device mode doesn’t.'}
                        </p>
                    </motion.div>
                )}

                {/* ── Reading ── */}
                {state === 'loading' && (
                    <motion.div key="loading" className={styles.stack} {...fade}>
                        <div className={styles.scanCard} data-glass="reg">
                            {preview && (
                                <div className={styles.previewFrame}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={preview} alt="Receipt being scanned" className={styles.previewImage} />
                                    <motion.span
                                        className={styles.scanBeam}
                                        animate={{ top: ['6%', '92%', '6%'] }}
                                        transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }}
                                    />
                                    <span className={styles.frameCorners} aria-hidden="true" />
                                </div>
                            )}
                            <p className={styles.scanTitle}>Reading your receipt…</p>
                            <p className={styles.scanText}>
                                {readingBy === 'device'
                                    ? 'Reading the text on this device'
                                    : slow ? 'A busy moment for the AI. A few more seconds…' : 'Every item, the taxes and the total'}
                            </p>
                            {readingBy === 'device' ? (
                                <>
                                    <div className={styles.progressWrap}><Progress label="Reading the receipt" value={progress} /></div>
                                    <span className={styles.scanPct}>{progress}%</span>
                                </>
                            ) : (
                                <Spinner size={22} />
                            )}
                            {readingBy === 'ai' && slow && (
                                <Button variant="secondary" leftIcon={<Zap size={16} />} onClick={() => void read('device', 'The AI is slow right now')}>
                                    Read it here instead
                                </Button>
                            )}
                        </div>
                    </motion.div>
                )}

                {/* ── Review ── */}
                {state === 'result' && reading && (
                    <motion.div key="result" className={styles.stack} {...fade}>
                        <div className={styles.resultHead} data-glass="reg">
                            {preview ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img src={preview} alt="" className={styles.thumb} />
                            ) : (
                                <IconTile size={48}><ScanLine size={20} /></IconTile>
                            )}
                            <div className={styles.resultHeadText}>
                                <span className={styles.resultEyebrow}>{ai ? 'AI scan' : 'On-device scan'}</span>
                                <span className={styles.resultTitle}>Here’s what we found</span>
                            </div>
                            <Tag tone={confidenceTone(confidence)}>
                                {confidenceLabel(confidence)} · {Math.round(confidence * 100)}%
                            </Tag>
                        </div>

                        {reading.by === 'device' && reading.because && (
                            <Notice tone="info" title={`${reading.because}, so your phone read this one`}>
                                It reads less than the AI does. Check the amount against the bill.
                            </Notice>
                        )}

                        {!inRupees && (
                            <Notice
                                tone="warning"
                                title={`This bill looks to be in ${billCurrency}`}
                                action={<Button variant="secondary" onClick={readAsRupees}>No, it’s in ₹</Button>}
                            >
                                SplitIT keeps every group in rupees. If it is in {billCurrency}, type what you paid in ₹ on
                                the next screen.
                            </Notice>
                        )}
                        {parsed?.currencyUnsure && (
                            <Notice tone="info" title="Read as rupees">
                                If this bill is in another currency, change the amount on the next screen.
                            </Notice>
                        )}
                        {ai?.notes && <Notice tone="info" title="Check the items">{ai.notes}</Notice>}

                        {ai && (
                            <div className={styles.receipt} data-glass="reg">
                                <div className={styles.receiptTop}>
                                    <span className={styles.receiptMerchant}>{ai.merchant || 'Receipt'}</span>
                                    {ai.date && <span className={styles.receiptDate}>{ai.date}</span>}
                                </div>
                                {ai.items.length > 0 && (
                                    <ul className={styles.items}>
                                        {ai.items.map((item, index) => (
                                            <li key={`${item.name}-${index}`} className={styles.item}>
                                                <span className={styles.itemName}>
                                                    {item.name}
                                                    {item.quantity > 1 && <span className={styles.itemQty}>×{item.quantity}</span>}
                                                </span>
                                                <span className={styles.itemPrice}>{formatCurrency(item.price, ai.currency)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                                <div className={styles.totals}>
                                    {ai.subtotal > 0 && (
                                        <div className={styles.totalRow}><span>Subtotal</span><span>{formatCurrency(ai.subtotal, ai.currency)}</span></div>
                                    )}
                                    {Object.entries(ai.taxes).map(([name, amount]) => (
                                        <div key={name} className={styles.totalRow}><span>{name}</span><span>{formatCurrency(amount, ai.currency)}</span></div>
                                    ))}
                                    <div className={cn(styles.totalRow, styles.grandTotal)}>
                                        <span>Total</span>
                                        <span>{formatCurrency(ai.total, ai.currency)}</span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {parsed && (
                            <>
                                <div className={styles.amountCard} data-glass="reg">
                                    <span className={styles.amountLabel}>Amount</span>
                                    <span className={cn(styles.amountValue, !parsed.amount && styles.amountMissing)}>
                                        {parsed.amount ? formatCurrency(parsed.amount, parsed.currency) : 'Not found'}
                                    </span>
                                    {!parsed.amount && <span className={styles.amountHint}>You can type it on the next screen.</span>}
                                </div>
                                <ListGroup>
                                    <ListRow title="Merchant" trailing={<span className={styles.fieldValue}>{parsed.merchant || '—'}</span>} />
                                    <ListRow
                                        title="Paid with"
                                        trailing={parsed.method ? <PaymentTag method={parsed.method} /> : <span className={styles.fieldValue}>—</span>}
                                    />
                                    {parsed.upiRef && (
                                        <ListRow
                                            title="UPI reference"
                                            trailing={<span className={cn(styles.fieldValue, styles.mono)}>{parsed.upiRef}</span>}
                                        />
                                    )}
                                </ListGroup>
                                <details className={styles.raw} data-glass="thin">
                                    <summary><FileText size={13} /> Show raw text</summary>
                                    <pre>{parsed.rawText}</pre>
                                </details>
                            </>
                        )}

                        <div className={styles.actions}>
                            {ai && ai.items.length > 0 && inRupees && (
                                <ListGroup>
                                    <ListRow
                                        onClick={() => setSplitOpen(true)}
                                        leading={<IconTile tone="success"><Users size={18} /></IconTile>}
                                        title="Split by items"
                                        subtitle={`Assign ${ai.items.length} items to people`}
                                        chevron
                                    />
                                </ListGroup>
                            )}
                            <Button fullWidth size="lg" loading={saving} leftIcon={<Check size={18} />} onClick={addAsExpense}>
                                Add as expense
                            </Button>
                            <Button fullWidth variant="ghost" leftIcon={<RotateCcw size={16} />} onClick={reset} disabled={saving}>
                                Scan another
                            </Button>
                        </div>
                    </motion.div>
                )}

                {/* ── Error ── */}
                {state === 'error' && (
                    <motion.div key="error" className={styles.stack} {...fade}>
                        <div className={styles.errorCard} data-glass="reg">
                            <span className={styles.errorIcon}><X size={26} /></span>
                            <p className={styles.errorTitle}>Couldn’t read that one</p>
                            <p className={styles.errorText}>{errorMsg}</p>
                            {preview ? (
                                <>
                                    <div className={styles.twoUp}>
                                        <Button leftIcon={<RotateCcw size={16} />} onClick={() => void read('ai')}>Try again</Button>
                                        <Button variant="secondary" leftIcon={<Camera size={16} />} onClick={reset}>New photo</Button>
                                    </div>
                                    <Button fullWidth variant="ghost" loading={saving} onClick={addAsExpense}>Type it in, keep the photo</Button>
                                </>
                            ) : (
                                <Button fullWidth leftIcon={<RotateCcw size={16} />} onClick={reset}>Start over</Button>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* ── Live viewfinder (portal escapes page transforms) ── */}
            {isClient && createPortal(
                <AnimatePresence>
                    {cameraOpen && (
                        <motion.div
                            key="camera"
                            ref={cameraRef}
                            tabIndex={-1}
                            data-focus-dialog
                            className={styles.camera}
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            role="dialog"
                            aria-modal="true"
                            aria-label="Camera"
                        >
                            <div className={styles.cameraBar}>
                                <span className={styles.cameraTitle}>Fit the receipt inside the frame</span>
                                <button type="button" className={styles.cameraButton} onClick={closeCamera} aria-label="Close camera">
                                    <X size={19} />
                                </button>
                            </div>
                            <div className={styles.cameraStage}>
                                <video ref={videoRef} autoPlay playsInline muted className={styles.video} />
                                <span className={styles.guide} aria-hidden="true" />
                            </div>
                            <div className={styles.cameraControls}>
                                <button
                                    type="button"
                                    className={styles.cameraButton}
                                    onClick={() => {
                                        closeCamera();
                                        galleryInputRef.current?.click();
                                    }}
                                    aria-label="Choose from gallery"
                                >
                                    <ImagePlus size={20} />
                                </button>
                                <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.9 }}
                                    className={styles.shutter}
                                    onClick={captureFrame}
                                    aria-label="Capture photo"
                                >
                                    <span className={styles.shutterInner} />
                                </motion.button>
                                <span className={styles.cameraSpacer} aria-hidden="true" />
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>,
                document.body
            )}

            <canvas ref={canvasRef} hidden />

            {ai && (
                <SplitByItems
                    isOpen={splitOpen}
                    onClose={() => setSplitOpen(false)}
                    items={ai.items}
                    taxes={ai.taxes}
                    total={ai.total}
                    merchant={ai.merchant}
                    groupId={groupId}
                    onCreateExpense={async (splits, title, total, splitGroupId) => {
                        setSplitOpen(false);
                        setSaving(true);
                        const receiptUrl = await uploadCurrentReceipt();
                        const params = new URLSearchParams({
                            title,
                            amount: String(total / 100),
                            category: ai.category || 'food',
                            splitData: JSON.stringify(splits),
                            groupId: splitGroupId,
                        });
                        if (receiptUrl) params.set('receiptUrl', receiptUrl);
                        goToComposer(params);
                    }}
                />
            )}
        </div>
    );
}
