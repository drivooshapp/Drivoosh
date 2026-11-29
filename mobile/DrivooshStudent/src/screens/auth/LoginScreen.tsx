import { saveSessionToken } from '../../api/session';
import LoadingScreen from '@/src/components/LoadingScreen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '../../api/apiClient';



export default function LoginScreen({ navigation, onLoginSuccess }: any) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email || !password) {
      Alert.alert('שגיאה', 'נא למלא את כל השדות');
      return;
    }

    try {
      setLoading(true);
      const response = await apiClient.post('/user/login', { email, password });
      const { token, user } = response.data;
      const { firstName, isSetupComplete } = user;
      const role = user?.role;
      const currentUserId = user?.id;

      if (!token || !firstName) {
        Alert.alert('שגיאה', 'התחברות נכשלה, לא התקבלו פרטי משתמש תקינים');
        return;
      }

      if (role === 'tutor') {
        Alert.alert('אין הרשאה', 'הגישה לאפליקציה זו מוגבלת לתלמידים בלבד. החשבון שלך מזוהה כמורה. אנא התחבר דרך אפליקציית המורים.');
        return;
      }

      await saveSessionToken(token);
      await AsyncStorage.setItem('userName', firstName);
      await AsyncStorage.setItem('currentUserId', currentUserId);
      await AsyncStorage.setItem('isSetupComplete', String(isSetupComplete));
      if (user.profileImage) {
        await AsyncStorage.setItem('profileImage', user.profileImage);
      }

      if (onLoginSuccess) {
        await onLoginSuccess();
      }

    } catch (error: any) {
      console.log("Error details:", error.response?.data || error.message);
      Alert.alert('שגיאה', error.response?.data?.message || 'התחברות נכשלה');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      Alert.alert('שחזור סיסמה', 'אנא הזן את כתובת האימייל שלך לקבלת קוד');
      return;
    }
    try {
      setLoading(true);
      const response = await apiClient.post('/user/forgotPassword', { email });
      Alert.alert('איפוס סיסמה', response.data.message);

      navigation.navigate('ResetPassword', { email })
    } catch (error: any) {
      Alert.alert('שגיאה', error.response?.data?.message || 'שגיאה בשליחת המייל');
    } finally {
      setLoading(false);
    }
  };

  if (loading) return <LoadingScreen />;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.inner}
      >
        <View style={styles.content}>
          <View style={styles.headerContainer}>
            <Image
              source={require('../../../assets/logo.png')}
              style={styles.logo}
              resizeMode="contain"
            />
            <Text style={styles.title}>התחברות</Text>
            <Text style={styles.subtitle}>התחבר לחשבון שלך כדי להמשיך</Text>
          </View>

          <View style={styles.form}>
            <View style={styles.inputContainer}>
              <Text style={styles.label}>אימייל</Text>
              <TextInput
                style={styles.input}
                placeholder="example@gmail.com"
                placeholderTextColor="#9CA3AF"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>סיסמה</Text>

              <View style={styles.passwordWrapper}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="•••••••••"
                  placeholderTextColor="#9CA3AF"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  textAlign="right"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeIcon}
                  activeOpacity={0.7}
                >
                  <Ionicons name={showPassword ? "eye-outline" : "eye-off-outline"} size={22} color="#888" />
                </TouchableOpacity>
              </View>

              <TouchableOpacity onPress={handleForgotPassword} style={styles.forgotBtn}>
                <Text style={styles.forgotText}>שכחת סיסמה?</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.button}
              onPress={handleLogin}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonText}>התחבר</Text>
            </TouchableOpacity>


            <TouchableOpacity
              onPress={() => navigation.navigate('Signup')}
              style={styles.linkContainer}
            >
              <Text style={styles.linkText}>
                אין לך חשבון? <Text style={styles.linkTextBold}>הירשם כאן</Text>
              </Text>
            </TouchableOpacity>

          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFFFFF' }, inner: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 24, justifyContent: 'center' },
  headerContainer: { alignItems: 'center', marginBottom: 32, },
  logo: { width: 80, height: 80, marginBottom: 16, borderRadius: 20, },
  title: { fontSize: 26, fontWeight: '700', color: '#111827', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, color: '#6B7280', marginTop: 4, textAlign: 'center' },
  form: { width: '100%' },
  inputContainer: { marginBottom: 16 },
  label: { fontSize: 13, color: '#666', marginBottom: 6, textAlign: 'right' },
  input: { paddingHorizontal: 16, fontSize: 16, color: '#111', textAlign: 'right', alignItems: 'center', backgroundColor: '#F3F4F6', height: 52, borderRadius: 12, paddingLeft: 14, },
  passwordWrapper: { flexDirection: 'row-reverse', alignItems: 'center', backgroundColor: '#F3F4F6', height: 52, borderRadius: 12, paddingLeft: 14, },
  eyeIcon: { padding: 4, },
  forgotBtn: { alignSelf: 'flex-start', marginTop: 8 },
  forgotText: { color: '#00C2E8', fontSize: 13, fontWeight: '500' },
  button: { height: 56, borderRadius: 28, backgroundColor: '#00C2E8', justifyContent: 'center', alignItems: 'center', marginTop: 10 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  linkContainer: { marginTop: 30, alignItems: 'center' },
  linkText: { fontSize: 14, color: '#888' },
  linkTextBold: { color: '#00C2E8', fontWeight: '600' },
});