import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalCard, LegalPage, Point } from '@/components/legal/LegalPage';
import { MIN_AGE, OWNER_NAME } from '@/lib/legal';

export const metadata: Metadata = {
    title: 'Terms',
    description: 'What you can expect from SplitIT, and what it expects from you.',
};

export default function TermsPage() {
    return (
        <LegalPage path="/terms" title="Terms of use" dated lead="What you can expect from SplitIT, and what it expects from you. By using SplitIT you agree to this.">
            <LegalCard title="What SplitIT is">
                <Point>
                    A free app for keeping track of shared expenses, made and run by {OWNER_NAME}.
                </Point>
                <Point title="It never holds or moves money">
                    SplitIT isn’t a bank, a wallet or a payment service. When you pay a friend, your own UPI app makes the payment.
                </Point>
                <Point title="“Paid” is what people say">
                    SplitIT can’t check with a bank. Look in your UPI app or bank before you confirm that money arrived.
                </Point>
            </LegalCard>

            <LegalCard title="Your account">
                <Point>You must be {MIN_AGE} or older, and use your own name and email.</Point>
                <Point>Keep your password and codes to yourself. If someone else gets in, sign out of all devices from your account and tell us.</Point>
                <Point>You can <Link href="/delete-account">delete your account</Link> whenever you’re settled up.</Point>
            </LegalCard>

            <LegalCard title="Using it fairly">
                <Point>Add only expenses that are real, and photos and details you’re allowed to share.</Point>
                <Point>Don’t use SplitIT to harass, cheat or impersonate anyone, to break the law, or to break into, overload or copy the service.</Point>
                <Point>An account that does this can be limited or closed.</Point>
            </LegalCard>

            <LegalCard title="What you add">
                <Point>It stays yours. You let SplitIT store it and show it to the people in your groups, so that the app can work.</Point>
                <Point>What you add to a group is part of that group’s history, and stays there if you leave.</Point>
                <Point>The <Link href="/privacy">privacy page</Link> says what happens to your data.</Point>
            </LegalCard>

            <LegalCard title="What can go wrong">
                <Point title="AI makes mistakes">
                    Scans, voice entry and the assistant can misread an amount or a name. Check before you save or pay.
                </Point>
                <Point title="It comes as it is">
                    SplitIT is free and run by one person. It can have faults or be unavailable, and features can change. Keep your own record of anything important.
                </Point>
                <Point title="Responsibility">
                    As far as the law allows, SplitIT isn’t responsible for money lost through a wrong entry, a payment to the wrong person, or a dispute between friends. Nothing here takes away rights the law gives you.
                </Point>
            </LegalCard>

            <LegalCard title="Changes">
                <Point>If these terms change in a way that matters, we’ll tell you in the app or by email first.</Point>
                <Point>If SplitIT ever closes, you’ll get notice and time to download your data.</Point>
                <Point>The laws of India apply. If something goes wrong, <Link href="/contact">write to us</Link> first, so we can try to put it right.</Point>
            </LegalCard>
        </LegalPage>
    );
}
