/** Indian mobile numbers: 10 digits starting 6-9. Stored and sent in E.164 without the plus, as Supabase expects. */
/** Test builds only (the test system's test sets): fake numbers in the 5-series, which no Indian mobile uses. */
const TEST_NUMBERS = process.env.EXPO_PUBLIC_TEST_NUMBERS === "on";

export const normaliseIndianMobile = (input: string): string | null => {
  const digits = input.replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  if (!(TEST_NUMBERS ? /^[5-9]\d{9}$/ : /^[6-9]\d{9}$/).test(local)) return null;
  return `91${local}`;
};

export const formatIndianMobile = (e164: string): string => {
  const local = e164.replace(/^\+?91/, "");
  return `+91 ${local.slice(0, 5)} ${local.slice(5)}`;
};
