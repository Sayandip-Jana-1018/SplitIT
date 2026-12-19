import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalAction, LegalCard, LegalPage, Point } from '@/components/legal/LegalPage';
import { CONTACT_EMAIL, OWNER_NAME, REPLY_WITHIN } from '@/lib/legal';

export const metadata: Metadata = {
    title: 'Contact',
    description: 'Who runs SplitIT, and how to reach them with a question, a problem or a complaint.',
};

export default function ContactPage() {
    return (
        <LegalPage path="/contact" title="Talk to us" lead={`${OWNER_NAME} makes and runs SplitIT, and answers questions and complaints, including those about your data.`}>
            <LegalCard title="Write to us">
                <LegalAction href={`mailto:${CONTACT_EMAIL}?subject=SplitIT`}>{CONTACT_EMAIL}</LegalAction>
                <Point>You’ll have an answer within {REPLY_WITHIN}, and usually much sooner.</Point>
            </LegalCard>

            <LegalCard title="What helps">
                <Point title="Use the email on your account">That’s how we know it’s you before we change or share anything.</Point>
                <Point title="If something broke">Say what you did and what you saw, and whether it was the website or the Android app. A screenshot helps.</Point>
                <Point title="If it’s about your data">Say what you’d like: a copy, a correction, or to have it deleted. You can also do most of it yourself: see <Link href="/privacy">your privacy</Link>.</Point>
                <Point title="If you found a security problem">Please write to us before telling anyone else, so it can be fixed first.</Point>
            </LegalCard>

            <LegalCard title="Stay safe">
                <Point>We never ask for your password, a sign-in code, your UPI PIN or money. If someone does in SplitIT’s name, it isn’t us.</Point>
            </LegalCard>
        </LegalPage>
    );
}
