import Svg, { Path } from 'react-native-svg';
import { useRef, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { googleAuthenticate, googleAvailable } from '../api/googleAuth';
import { finishLogin, type LoginResponse } from '../api/session';

const GoogleLogo = () => (
  <Svg width={20} height={20} viewBox="0 0 48 48">
    <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.6 32.9 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.7 1.1 7.8 3l5.7-5.7C34.6 6.5 29.6 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.7-.4-3.5z" />
    <Path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.5 16.1 18.9 12 24 12c3 0 5.7 1.1 7.8 3l5.7-5.7C34.6 6.5 29.6 4 24 4c-7.7 0-14.3 4.4-17.7 10.7z" />
    <Path fill="#4CAF50" d="M24 44c5.1 0 9.8-2 13.3-5.2l-6.1-5C29.1 35.5 26.7 36 24 36c-5.2 0-9.6-3.1-11.3-7.6l-6.5 5C9.6 39.5 16.3 44 24 44z" />
    <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-1.1 3-3.3 5.4-6.1 6.8l6.1 5C39.5 36.5 44 30.7 44 24c0-1.3-.1-2.7-.4-3.5z" />
  </Svg>
);

type Props =
    | { operation: 'login'; onLoginSuccess?: () => void | Promise<void> }
    | { operation: 'register'; onLoginSuccess?: () => void | Promise<void>; signup: { firstName: string; lastName: string; acceptedTerms: boolean } }
    | { operation: 'link'; onLinked?: () => void };

export default function GoogleAuthButton(props: Props) {
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    if (!googleAvailable) return null;
    const label = props.operation === 'link' ? 'קישור חשבון Google' :
        props.operation === 'register' ? 'הרשמה עם Google' : 'התחברות עם Google';

    const onPress = async () => {
        if (running.current) return;
        if (props.operation === 'register' && !props.signup.acceptedTerms) {
            Alert.alert('אישור תנאים', 'יש לאשר את תנאי השימוש ומדיניות הפרטיות לפני ההרשמה.');
            return;
        }
        running.current = true;
        setBusy(true);
        try {
            const result = await googleAuthenticate(props.operation, props.operation === 'register' ? props.signup : undefined);
            if (!result) return;
            if (props.operation === 'link') {
                props.onLinked?.();
                Alert.alert('Google', 'חשבון Google קושר בהצלחה.');
            } else {
                await finishLogin(result as LoginResponse, 'student');
                await props.onLoginSuccess?.();
            }
        } catch (error: any) {
            Alert.alert('Google', error.response?.data?.message || 'לא ניתן להשלים את הכניסה עם Google כרגע.');
        } finally {
            running.current = false;
            setBusy(false);
        }
    };

    return (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} disabled={busy}
            onPress={onPress} style={[styles.button, busy && styles.busy]}>
            {busy ? <ActivityIndicator color="#0194b1" /> : <><GoogleLogo /><Text style={styles.text}>{label}</Text></>}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    button: { alignSelf: 'stretch', minHeight: 44, marginVertical: 10, borderWidth: 1,
        borderColor: '#dadce0', borderRadius: 28, flexDirection: 'row-reverse', gap: 10, justifyContent: 'center', alignItems: 'center', backgroundColor: '#fff' },
    busy: { opacity: 0.7 },
    text: { color: '#3c4043', fontSize: 15, fontWeight: '600' },
});
