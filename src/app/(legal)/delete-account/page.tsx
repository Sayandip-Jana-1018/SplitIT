import type { Metadata } from 'next';
import { LegalAction, LegalCard, LegalPage, Point } from '@/components/legal/LegalPage';
import { CONTACT_EMAIL, REPLY_WITHIN } from '@/lib/legal';

export const metadata: Metadata = {
    title: 'Delete your account',
    description: 'How to delete your SplitIT account, what is erased and what stays with your groups.',
};

/** What it says is what src/lib/accountDeletion.ts does; the two change together. */
export default function DeleteAccountPage() {
    return (
        <LegalPage path="/delete-account" title="Delete your account" lead="You can do it yourself in a minute. It happens straight away and can’t be undone.">
            <LegalCard title="How to do it">
                <Point title="Settle up first">While you owe someone, are owed, or a payment is still open, the account can’t be deleted: that money would be lost track of.</Point>
                <Point title="On the website">Settings, then Your data, then Delete account.</Point>
                <Point title="In the Android app">Profile, then Privacy and data, then Delete account.</Point>
                <LegalAction href="/settings">Open settings</LegalAction>
            </LegalCard>

            <LegalCard title="What is erased">
                <Point title="You">Your name, email, photo, phone number, UPI ID and password, and your Google or GitHub sign-in.</Point>
                <Point title="What was only yours">Personal spending, budgets, recurring expenses you set up, contacts, notifications and any saved chats with the assistant.</Point>
                <Point title="Every sign-in">All your phones and browsers are signed out and forgotten.</Point>
            </LegalCard>

            <LegalCard title="What stays with your groups">
                <Point>
                    Expenses, payments, receipt photos and messages you shared stay in each group, under “Deleted user” instead of your name, so everyone’s balances still add up.
                </Point>
                <Point>Words people typed themselves aren’t changed: your name in a title or a message, an alert a friend already received, or your email in a friend’s contacts.</Point>
                <Point>A group you own passes to another member. One that only you were in is closed, and nobody can open it.</Point>
            </LegalCard>

            <LegalCard title="If you can’t sign in">
                <Point>
                    Write to <a href={`mailto:${CONTACT_EMAIL}?subject=Delete%20my%20SplitIT%20account`}>{CONTACT_EMAIL}</a> from the email on your account, and we’ll delete it for you within {REPLY_WITHIN}.
                </Point>
            </LegalCard>

            <LegalCard title="Only want to remove some things?">
                <Point>You can delete an expense, a personal expense, a recurring one or a contact on its own, and keep your account.</Point>
            </LegalCard>
        </LegalPage>
    );
}
