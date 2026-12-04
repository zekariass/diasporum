import { Redirect } from "expo-router";

/** Legacy route: community switching now lives on the Discover tab. */
export default function CommunitiesRedirect() {
  return <Redirect href="/(app)/(tabs)/discover" />;
}
