/**
 * New group flow (choose people → name and settings) as one stack, so
 * creating the group can replace the whole flow with the conversation.
 */
import { Stack } from 'expo-router';

export default function NewGroupLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
