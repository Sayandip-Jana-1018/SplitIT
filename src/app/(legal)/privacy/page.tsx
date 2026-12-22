import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalCard, LegalPage, Point } from '@/components/legal/LegalPage';
import { CONTACT_EMAIL, MIN_AGE, OWNER_NAME, REPLY_WITHIN } from '@/lib/legal';

export const metadata: Metadata = {
    title: 'Privacy',
    description: 'What SplitIT keeps about you, why, who else handles it, and how to download or delete it.',
};

/**
 * What SplitIT does with people's data, in plain words. Every sentence describes the code as it is,
 * so a change to what's kept, sent or deleted changes this page too (and LEGAL_UPDATED with it):
 * the records are in prisma/schema.prisma, what leaving erases in src/lib/accountDeletion.ts, the
 * download in src/lib/services/account.ts, what AI is sent in receiptScan.ts, voiceParse.ts and
 * api/ai/chat, and what an error report holds in src/lib/errorReports. Written to India's Digital
 * Personal Data Protection Rules, 2025 (rules 3, 9 and 14), which apply from 13 May 2027.
 */
export default function PrivacyPage() {
    return (
        <LegalPage path="/privacy" title="Your privacy" dated lead="What SplitIT keeps about you, why, who else handles it, and how to take it back.">
            <LegalCard title="In short">
                <Point>SplitIT keeps what it needs to split expenses. There are no ads and no trackers, and your data is never sold.</Point>
                <Point>The people in a group see what’s in that group. Other people on SplitIT don’t.</Point>
                <Point>You can download your data or delete your account at any time.</Point>
            </LegalCard>

            <LegalCard title="What SplitIT keeps, and why">
                <Point title="Your account">
                    Your name and email, and your photo, phone number and UPI ID if you add them. If you sign in with Google or GitHub, your name, email and photo come from there. Your password is kept only in a scrambled form nobody can read back. This signs you in, shows friends who you are and lets them pay you.
                </Point>
                <Point title="Your groups">
                    Groups, expenses, recurring expenses, who paid and who owes, payments with their notes and UPI references, receipt photos, messages, invitations, and a log of changes. This works out everyone’s balance and shows how it got there.
                </Point>
                <Point title="Only yours">
                    Personal spending, budgets, contacts you type in, and your notifications. Your groups never see these. SplitIT never reads your phone’s address book. Chats with the assistant aren’t saved; those from before 20 December 2026 were, and go when you delete your account.
                </Point>
                <Point title="Your progress">
                    Your level, streak and badges are counted from your expenses when you look, not stored. SplitIT keeps only how you choose to show them, and whose invite brought you here.
                </Point>
                <Point title="Your devices">
                    The phones you sign in on, and the browsers you turn notifications on in: their name or type, the app’s version and when they were last used. This keeps you signed in, delivers notifications and lets you sign a phone out.
                </Point>
                <Point title="Technical records">
                    Like any website, the server sees your IP address and what was asked for. This keeps SplitIT running and stops abuse. If the Android app breaks, it sends a crash report with the error, your phone’s model and your account’s ID. If the website or the server breaks, a report says what failed, where in the code and in which browser, without your name, account or IP address.
                </Point>
            </LegalCard>

            <LegalCard title="What stays on your device">
                <Point title="Payment alerts, on Android">
                    If you turn on payment capture, SplitIT reads payment notifications on your phone. Their text never leaves it. Only what you choose to add is saved: the amount, the name and the reference. Signing out turns capture off and deletes what it kept.
                </Point>
                <Point title="A copy for when you’re offline">
                    The phone app keeps your groups on the phone so they open without a connection. Signing out deletes that copy.
                </Point>
                <Point title="Cookies and browser storage">
                    The website uses only the cookies it needs: some keep you signed in safely, and one, for 30 days, helps stop abuse. Your browser also remembers the look you chose and an expense you haven’t finished.
                </Point>
            </LegalCard>

            <LegalCard title="When you use AI">
                <Point>
                    AI scan, voice entry and the assistant use Google’s Gemini. Nothing goes to it until you use one of them.
                </Point>
                <Point title="What is sent">
                    For a scan, the photo of the bill. For voice, what you said, with the group’s name and its members’ names. For the assistant, your question, with your name, your groups, their members and balances, what you’ve spent by category, and up to ten recent expenses.
                </Point>
                <Point title="What Google may do with it">
                    Google may use it to improve its products, and people who work for Google may read it. So leave out anything private. Typing an expense, or the website’s on-device scan, sends Google nothing.
                </Point>
                <Point title="Speaking on the website">
                    Your browser turns your speech into text first, and some browsers do that on their maker’s servers, such as Google’s or Apple’s.
                </Point>
            </LegalCard>

            <LegalCard title="Who can see it">
                <Point title="People in your groups">
                    Your name, photo, email and UPI ID, and everything in the groups you share. They see your badges only if you choose to show them.
                </Point>
                <Point title="The person who runs SplitIT">
                    {OWNER_NAME} can open the database when something needs fixing or you ask for help.
                </Point>
                <Point title="The companies SplitIT runs on">
                    Vercel runs the website and server. Neon holds the database and Supabase the photos. Upstash counts requests to stop abuse. Google sends emails and Android notifications, and signs you in if you choose it, as does GitHub. Your browser’s maker delivers its notifications, which are encrypted. Expo delivers app updates, and Sentry receives crash and error reports.
                </Point>
                <Point title="Outside India">
                    SplitIT’s server and its error reports are in the United States, and these companies may keep data in other countries too.
                </Point>
                <Point title="Your UPI app">
                    When you tap Pay, it gets the name, UPI ID, amount and note. SplitIT never sees your bank account, card or UPI PIN.
                </Point>
                <Point title="The law">
                    Data is given to authorities only when the law requires it.
                </Point>
            </LegalCard>

            <LegalCard title="How long it’s kept">
                <Point>For as long as you have an account. Emailed codes stop working after 10 minutes.</Point>
                <Point>An expense deleted from a group is hidden but kept, so the group’s history still adds up.</Point>
                <Point>
                    <Link href="/delete-account">Deleting your account</Link> erases your details straight away. The database’s own recovery copies may hold them for a short while after.
                </Point>
            </LegalCard>

            <LegalCard title="What you can do">
                <Point title="See it">
                    Download your data from Settings on the website, or Profile, then Privacy and data, in the app. Receipt photos aren’t in the file: open them from your expenses.
                </Point>
                <Point title="Correct it">Edit your profile and your expenses in the app, or ask us.</Point>
                <Point title="Change your mind">
                    Notifications and payment capture turn off where you turned them on, and AI is used only when you use it.
                </Point>
                <Point title="Delete it">
                    Delete single items where they are, or <Link href="/delete-account">your whole account</Link>.
                </Point>
                <Point title="Choose someone to act for you">
                    You can name a person to use these rights for you if you die or can’t use them yourself. Write to us.
                </Point>
                <Point title="Ask or complain">
                    Write to {OWNER_NAME} at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> from the email on your account. You’ll have an answer within {REPLY_WITHIN}. If it doesn’t settle things, you can complain to the Data Protection Board of India.
                </Point>
            </LegalCard>

            <LegalCard title="Keeping it safe">
                <Point>
                    Everything travels encrypted, receipt photos open only for the people in their group, and each sign-in can be ended from your account. If your data is ever exposed, we’ll tell you without delay, with what happened and what to do.
                </Point>
                <Point>SplitIT is for people aged {MIN_AGE} and over.</Point>
                <Point>If this page changes in a way that matters to you, we’ll tell you in the app or by email first.</Point>
            </LegalCard>
        </LegalPage>
    );
}
