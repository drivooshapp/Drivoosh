import ProfileEditField from './ProfileEditField';
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Address, changeCity, fullAddress, searchCities, searchStreets, streetWithNumber } from '../utils/address';

interface Props {
    value: Address;
    onChange: (value: Address) => void;
    errors?: { city?: string; street?: string };
    scrollableForm?: boolean;
}

export default function AddressPicker({ value, onChange, errors, scrollableForm }: Props) {
    const [suggestFor, setSuggestFor] = useState<'city' | 'street' | null>(null);
    const cityAtStart = useRef<Address | null>(null);
    const fields = [
        { key: 'city', label: 'עיר / יישוב', icon: 'location-outline', error: errors?.city },
        { key: 'street', label: 'רחוב', icon: 'map-outline', error: errors?.street },
        { key: 'houseNumber', label: 'מספר בית (אופציונלי)', icon: 'home-outline' },
    ] as const;

    const Field = scrollableForm ? ProfileEditField : TextInput;

    return (
        <View>
            {fields.map(({ key, label, icon, ...field }) => {
                const error = 'error' in field ? field.error : undefined;
                const show = suggestFor === key && Boolean(value[key].trim());
                const results = show
                    ? key === 'city' ? searchCities(value.city) : searchStreets(value.cityCode, value.street)
                    : [];

                return (
                    <View key={key} style={styles.field}>
                        <View style={[styles.inputRow, error && styles.errorBorder]}>
                            <Ionicons name={icon} size={18} color="#0194b1" />
                            <Field
                                accessibilityLabel={label}
                                placeholder={label}
                                placeholderTextColor="#777"
                                style={styles.input}
                                value={value[key]}
                                autoCorrect={false}
                                onFocus={() => {
                                    cityAtStart.current = key === 'city' ? value : null;
                                    setSuggestFor(null);
                                }}
                                onChangeText={text => {
                                    setSuggestFor(key === 'houseNumber' ? null : key);
                                    onChange(key === 'city'
                                        ? changeCity(cityAtStart.current ?? value, text)
                                        : { ...value, [key]: text });
                                }}
                            />
                        </View>
                        {error ? <Text style={styles.error}>{error}</Text> : null}
                        {show && results.length === 0 ? (
                            <Text style={styles.hint}>לא נמצאו הצעות. אפשר להמשיך בהזנה ידנית.</Text>
                        ) : null}
                        {results.map(result => (
                            <Pressable
                                key={result.code ?? result.label}
                                accessibilityRole="button"
                                style={styles.suggestion}
                                onPress={() => {
                                    const updated = key === 'city'
                                        ? changeCity(cityAtStart.current ?? value, result.label, result.code)
                                        : { ...value, street: result.label };
                                    cityAtStart.current = key === 'city' ? updated : null;
                                    onChange(updated);
                                    setSuggestFor(null);
                                }}
                            >
                                <Text style={styles.text}>{result.label}</Text>
                            </Pressable>
                        ))}
                    </View>
                );
            })}
            {value.city.trim() && value.street.trim() ? (
                <Text style={styles.preview}>{fullAddress(value.city, streetWithNumber(value))}</Text>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    field: { marginBottom: 12 },
    inputRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1.5, borderBottomColor: '#d7d7d7', paddingHorizontal: 5 },
    input: { flex: 1, minHeight: 42, color: '#333', fontSize: 15, textAlign: 'right', writingDirection: 'rtl' },
    suggestion: { justifyContent: 'center', minHeight: 44, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: '#eee' },
    text: { color: '#333', textAlign: 'right', writingDirection: 'rtl' },
    preview: { color: '#0194b1', textAlign: 'right', writingDirection: 'rtl', marginBottom: 12 },
    hint: { color: '#666', textAlign: 'right', marginTop: 4 },
    error: { color: '#D32F2F', textAlign: 'right' },
    errorBorder: { borderBottomColor: '#D32F2F' },
});
