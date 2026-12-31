/** Add people to an existing group: the New group picker in add mode. */
import { useLocalSearchParams } from 'expo-router';

import ChoosePeopleScreen from '@/features/groups/screens/choose-people-screen';

export default function AddGroupMembersRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ChoosePeopleScreen groupId={String(id)} />;
}
