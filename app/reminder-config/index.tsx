import { Redirect } from 'expo-router';

export default function ReminderConfigRedirect() {
  return <Redirect href="/account?assistant_permissions=1" />;
}
