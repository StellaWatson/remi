import { TextField } from '@/src/components/ui/TextField';
import { useStrings } from '@/src/i18n';

export type BirthDateParts = { day: string; month: string; year: string };

type Props = {
  value: BirthDateParts;
  onChange: (value: BirthDateParts) => void;
  error?: string | null;
};

/**
 * Birth date as three number fields (day, month, year). Works the same on phones
 * and the web, where a native date picker isn't available. Place inside a `Group`.
 */
export function BirthDateFields({ value, onChange, error }: Props) {
  const s = useStrings().birthDate;
  const digits = (text: string) => text.replace(/\D/g, '');
  return (
    <>
      <TextField
        label={s.day}
        value={value.day}
        onChangeText={(day) => onChange({ ...value, day: digits(day) })}
        placeholder={s.dayPlaceholder}
        keyboardType="number-pad"
        maxLength={2}
        autoComplete="birthdate-day"
        testID="birth-day"
      />
      <TextField
        label={s.month}
        value={value.month}
        onChangeText={(month) => onChange({ ...value, month: digits(month) })}
        placeholder={s.monthPlaceholder}
        keyboardType="number-pad"
        maxLength={2}
        autoComplete="birthdate-month"
        testID="birth-month"
      />
      <TextField
        label={s.year}
        value={value.year}
        onChangeText={(year) => onChange({ ...value, year: digits(year) })}
        placeholder={s.yearPlaceholder}
        keyboardType="number-pad"
        maxLength={4}
        autoComplete="birthdate-year"
        error={error}
        testID="birth-year"
      />
    </>
  );
}
