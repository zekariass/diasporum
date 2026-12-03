/**
 * Dating inbox — only matchmaking-linked conversations (mailbox=DATING).
 * Reuses the shared messaging inbox with the dating section's own header
 * and bottom navigation so match chats no longer mix into the main
 * Messages tab.
 */

import React from 'react';
import { router } from 'expo-router';

import { InboxScreen } from '@/features/messaging/screens/messages-screen';
import {
  DatingBottomNavigation,
  ScreenHeader,
} from '../components/matchmaking-ui';

export default function DatingMessagesScreen() {
  return (
    <InboxScreen
      title="Messages"
      filter={{ mailbox: ['DATING'] }}
      header={
        <ScreenHeader
          title="Messages"
          subtitle="Chats with your matches"
          navMenu
        />
      }
      footer={<DatingBottomNavigation active="messages" />}
      emptyState={{
        title: 'No dating chats yet',
        body: 'When a like becomes mutual, the conversation with your match appears here.',
        actionLabel: 'Discover people',
        actionIcon: 'heart-outline',
        onAction: () => router.replace('/(app)/matchmaking' as never),
      }}
    />
  );
}
