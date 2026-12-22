import { Redirect } from 'expo-router';

export default function ReminderConfigRedirect() {
  return <Redirect href="/operations?assistant_permissions=1" />;
}
