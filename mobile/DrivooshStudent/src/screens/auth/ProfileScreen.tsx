import { displayProfileValue, profileText } from '../../utils/profileDisplay';
import ProfileEditField from '@/src/components/ProfileEditField';
import GoogleAuthButton from '@/src/components/GoogleAuthButton';
import AddressPicker from '@/src/components/AddressPicker';
import { emptyAddress, fullAddress, loadAddress, profileAddress } from '@/src/utils/address';
import { clearSession } from '../../api/session';
import LoadingScreen from '@/src/components/LoadingScreen';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import React, { useCallback, useState, useRef } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, KeyboardTypeOptions, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import apiClient from '../../api/apiClient';

interface UserProfile {
    firstName: string;
    lastName: string;
    identityNumber: string;
    phoneNumber: string;
    email: string;
    city: string;
    street: string;
    profileImage?: string;
    isSetupComplete: boolean;
    googleLinked?: boolean;
    studentFields?: {
        hasPassedTheory?: boolean;
    };
    chosenTutor?: {
        id: string;
        pricePerLesson: number;
        user: {
            firstName: string;
            lastName: string;
            profileImage: string;
        };
    };
}

interface InputFieldProps {
    label: string;
    value: unknown;
    editable?: boolean;
}

const ProfileScreen: React.FC<any> = ({ onSetupComplete, onLogout }) => {
    const profileRequest = useRef(0);
    const navigation = useNavigation<any>();
    const [profile, setProfile] = useState<UserProfile | null>(null);
    const [isModalVisible, setModalVisible] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [tempProfile, setTempProfile] = useState<any>({});
    const [address, setAddress] = useState(emptyAddress);
    const [fetching, setFetching] = useState(true);
    const [loading, setLoading] = useState(false);

    useFocusEffect(
        useCallback(() => {
            fetchProfile();
        }, [])
    );

    const fetchProfile = async (showLoading = true) => {
        const request = ++profileRequest.current;
        try {
            if (showLoading) setFetching(true);
            const response = await apiClient.get('/student/myProfile');
            if (request !== profileRequest.current) return;
            setProfile(response.data);
        } catch (error) {
            console.error("שגיאה בטעינת הפרופיל:", error);
            Alert.alert('שגיאה', 'תקלה בהצגת נתוני משתמש');
        } finally {
            if (request === profileRequest.current) setFetching(false);
        }
    };

    const handleDeleteAccount = () => {
        Alert.alert(
            "מחיקת חשבון",
            "מחיקת החשבון תסיר פרטים אישיים ותבטל שיעורים שלא הושלמו. היסטוריית שיעורים משותפת תישמר ללא הפרטים שהוסרו.",
            [
                { text: "ביטול", style: "cancel" },
                {
                    text: "מחק חשבון",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            setLoading(true);
                            await apiClient.delete('/user/deleteAccount', { data: { confirm: true } });
                            await clearSession();
                            Alert.alert("החשבון נמחק", "חשבונך הוסר בהצלחה.");

                            if (onLogout) onLogout();
                        } catch (error: any) {
                            Alert.alert("שגיאה", error.response?.data?.message || "לא ניתן היה למחוק את החשבון כרגע.");
                        } finally {
                            setLoading(false);
                        }
                    }
                }
            ]
        );
    };

    const validateAndFormatPhone = (phone: string) => {
        if (!phone) {
            return { isValid: false, error: 'נא להזין מספר טלפון' };
        }

        const cleanNumber = phone.replace(/\D/g, '');

        const isValidLength = cleanNumber.length >= 9 && cleanNumber.length <= 12;
        if (!isValidLength) {
            return { isValid: false, error: 'מספר טלפון חייב להכיל 9 עד 12 ספרות' };
        }

        const isRepeated = /^(\d)\1+$/.test(cleanNumber);
        if (isRepeated) {
            return { isValid: false, error: 'מספר לא תקין (רצף ספרות זהות)' };
        }

        let prefixCheck = '';
        if (cleanNumber.startsWith('0')) {
            prefixCheck = cleanNumber[1];
        } else if (cleanNumber.startsWith('972')) {
            prefixCheck = cleanNumber[3];
        } else {
            prefixCheck = cleanNumber[0];
        }

        const validPrefixes = ['2', '3', '4', '5', '7', '8', '9'];
        if (!validPrefixes.includes(prefixCheck)) {
            return { isValid: false, error: 'קידומת ישראלית לא מוכרת' };
        }

        let formatted = '';
        if (cleanNumber.startsWith('0')) {
            formatted = `+972${cleanNumber.substring(1)}`;
        } else if (cleanNumber.startsWith('972')) {
            formatted = `+${cleanNumber}`;
        } else {
            formatted = `+972${cleanNumber}`;
        }

        return { isValid: true, formatted };
    };

    const handleSave = async () => {
        try {
            setErrors({});
            const newErrors: Record<string, string> = {};

            if (!tempProfile.firstName || !tempProfile.firstName.trim()) {
                newErrors.firstName = 'שם פרטי הוא שדה חובה';
            }
            if (!tempProfile.lastName || !tempProfile.lastName.trim()) {
                newErrors.lastName = 'שם משפחה הוא שדה חובה';
            }
            if (!tempProfile.identityNumber || !tempProfile.identityNumber.trim()) {
                newErrors.identityNumber = 'מספר זהות הוא שדה חובה';
            }
            const savedAddress = profileAddress(address, { city: tempProfile.city, street: tempProfile.street });
            if (!savedAddress.city?.trim()) {
                newErrors.city = 'עיר היא שדה חובה';
            }
            if (!savedAddress.street?.trim()) {
                newErrors.street = 'רחוב הוא שדה חובה';
            }

            if (tempProfile.hasPassedTheory !== true) {
                newErrors.hasPassedTheory = 'חובה לאשר שעברת את מבחן התאוריה';
            }

            const phoneResult = validateAndFormatPhone(tempProfile.phoneNumber);
            if (!phoneResult.isValid) {
                newErrors.phoneNumber = phoneResult.error || 'מספר טלפון לא תקין';
            }

            if (Object.keys(newErrors).length > 0) {
                setErrors(newErrors);
                return;
            }

            setLoading(true);

            const sanitizedProfile = {
                ...tempProfile,
                firstName: tempProfile.firstName.trim(),
                lastName: tempProfile.lastName.trim(),
                identityNumber: tempProfile.identityNumber.trim(),
                ...savedAddress,
                phoneNumber: phoneResult.formatted,
                hasPassedTheory: tempProfile.hasPassedTheory === true
            };

            const response = await apiClient.put('/student/updateProfile', sanitizedProfile);

            setProfile(prev => {
                if (!prev) return response.data.user;
                return {
                    ...prev,
                    ...response.data.user,
                    chosenTutor: prev.chosenTutor
                };
            });

            const setupComplete = response.data.user.isSetupComplete;

            await AsyncStorage.setItem(
                'isSetupComplete',
                setupComplete ? 'true' : 'false'
            );

            if (setupComplete && onSetupComplete) {
                onSetupComplete();
            }

            setModalVisible(false);
            Alert.alert("בוצע", "הפרופיל עודכן בהצלחה");

        } catch (error: any) {
            console.error("Update Error full object:", error);

            const serverMessage = error.response?.data?.message;

            if (serverMessage && serverMessage.includes('טלפון')) {
                setErrors(prev => ({ ...prev, phoneNumber: serverMessage }));
            } else {
                Alert.alert("שגיאה", serverMessage || "תקלה בעדכון הנתונים");
            }
        } finally {
            setLoading(false);
        }
    };

    const closeModal = () => {
        setModalVisible(false);
    };

    if (fetching) return <LoadingScreen />;

    if (!profile) return null;

    const hasPassedTheoryValue = profile.studentFields?.hasPassedTheory;
    const theoryDisplayString = hasPassedTheoryValue === true ? 'עבר/ה' : hasPassedTheoryValue === false ? 'טרם עבר' : '';

    return (
        <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.container}
        >
            <ScrollView contentContainerStyle={styles.scrollContent} >
                <Modal visible={isModalVisible} animationType="fade" transparent={true} statusBarTranslucent onRequestClose={closeModal}>
                    <View style={styles.modalOverlay}>
                        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalContent}>
                            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="none" style={{ flexShrink: 1 }}>
                            <Text style={styles.modalHeader}>עדכון פרטים</Text>

                            {[
                                { key: 'firstName', placeholder: 'שם פרטי', keyboard: 'default', isRtl: true },
                                { key: 'lastName', placeholder: 'שם משפחה', keyboard: 'default', isRtl: true },
                                { key: 'identityNumber', placeholder: 'מספר זהות', keyboard: 'phone-pad', isRtl: true },
                                { key: 'phoneNumber', placeholder: 'טלפון', keyboard: 'phone-pad', isRtl: true },
                            ].map((field) => (
                                <View key={field.key} style={{ width: '100%', marginBottom: 15 }}>
                                    <View style={[styles.modalInputWrapper, errors[field.key] && { borderBottomColor: '#D32F2F' }]}>
                                        <Ionicons name="pencil-sharp" size={14} color="#cccccc" />
                                        <ProfileEditField
                                            style={[
                                                styles.modalInput,
                                                {
                                                    color: (tempProfile[field.key] || '').trim() ? '#333' : '#BDBDBD',
                                                    textAlign: field.isRtl ? 'right' : 'left'
                                                }
                                            ]}
                                            placeholder={field.placeholder}
                                            placeholderTextColor="#b3b3b3"
                                            value={tempProfile[field.key] || ''}
                                            keyboardType={field.keyboard as KeyboardTypeOptions}
                                            onChangeText={(val) => {
                                                if (errors[field.key]) {
                                                    setErrors(prev => {
                                                        const copy = { ...prev };
                                                        delete copy[field.key];
                                                        return copy;
                                                    });
                                                }
                                                setTempProfile({ ...tempProfile, [field.key]: val });
                                            }}
                                        />
                                    </View>

                                    {errors[field.key] ? (
                                        <Text style={styles.errorText}>{errors[field.key]}</Text>
                                    ) : null}
                                </View>
                            ))}

                            <AddressPicker scrollableForm value={address} errors={errors} onChange={next => {
                                setAddress(next);
                                setErrors(prev => ({ ...prev, city: '', street: '' }));
                            }} />

                            <View style={styles.theorySection}>
                                <Text style={styles.theoryLabel}>
                                    האם עברת את מבחן התאוריה?
                                </Text>

                                <View style={styles.theoryOptions}>
                                    <TouchableOpacity
                                        style={[
                                            styles.theoryOption,
                                            tempProfile.hasPassedTheory === true && styles.theoryOptionSelected
                                        ]}
                                        onPress={() => {
                                            setTempProfile({
                                                ...tempProfile,
                                                hasPassedTheory: true
                                            });

                                            if (errors.hasPassedTheory) {
                                                setErrors(prev => {
                                                    const copy = { ...prev };
                                                    delete copy.hasPassedTheory;
                                                    return copy;
                                                });
                                            }
                                        }}
                                    >
                                        <Ionicons
                                            name={tempProfile.hasPassedTheory === true ? 'radio-button-on' : 'radio-button-off'}
                                            size={20}
                                            color={tempProfile.hasPassedTheory === true ? '#00C2E8' : '#999'}
                                        />
                                        <Text style={styles.theoryOptionText}>כן</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[
                                            styles.theoryOption,
                                            tempProfile.hasPassedTheory === false && styles.theoryOptionSelected
                                        ]}
                                        onPress={() => {
                                            setTempProfile({
                                                ...tempProfile,
                                                hasPassedTheory: false
                                            });

                                            if (errors.hasPassedTheory) {
                                                setErrors(prev => {
                                                    const copy = { ...prev };
                                                    delete copy.hasPassedTheory;
                                                    return copy;
                                                });
                                            }
                                        }}
                                    >
                                        <Ionicons
                                            name={tempProfile.hasPassedTheory === false ? 'radio-button-on' : 'radio-button-off'}
                                            size={20}
                                            color={tempProfile.hasPassedTheory === false ? '#00C2E8' : '#999'}
                                        />
                                        <Text style={styles.theoryOptionText}>לא</Text>
                                    </TouchableOpacity>
                                </View>

                                {errors.hasPassedTheory ? (
                                    <Text style={styles.errorText}>
                                        {errors.hasPassedTheory}
                                    </Text>
                                ) : null}
                            </View>

                            <TouchableOpacity
                                style={[styles.saveBtn, loading && { opacity: 0.7 }]}
                                onPress={handleSave}
                                disabled={loading}
                            >
                                {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveBtnText}>שמור שינויים</Text>}
                            </TouchableOpacity>

                            <TouchableOpacity onPress={closeModal}>
                                <Text style={styles.cancelText}>ביטול</Text>
                            </TouchableOpacity>
                            </ScrollView>
                        </KeyboardAvoidingView>
                    </View>
                </Modal>

                <View style={styles.imageSection}>
                    <View style={styles.imageContainer}>
                        {profileText(profile.profileImage) ? (
                            <Image
                                source={{ uri: profileText(profile.profileImage) }}
                                style={styles.profileImage}
                            />
                        ) : (
                            <View style={[styles.profileImage, styles.initialsContainer]}>
                                <Text style={styles.initialsText}>
                                    {profileText(profile.firstName)?.charAt(0).toUpperCase() ?? '?'}
                                </Text>
                            </View>
                        )}
                        <TouchableOpacity style={styles.cameraIconBadge}>
                            <Ionicons name="camera-outline" size={20} color="black" />
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.actionButtonsContainer}>
                    <TouchableOpacity
                        style={styles.outlineButton}
                        onPress={() => {
                            setTempProfile({
                                ...profile,
                                hasPassedTheory: profile.studentFields?.hasPassedTheory === true
                            });
                            setAddress(loadAddress(profile.city, profile.street));
                            setErrors({});
                            setModalVisible(true);
                        }}
                    >
                        <Text style={styles.outlineButtonText}>
                            עדכן פרטים
                        </Text>
                    </TouchableOpacity>
                </View>

                <View style={styles.formSection}>
                    <Text style={styles.sectionTitle}>פרטים אישיים</Text>
                    <InputField label="שם פרטי" value={profile.firstName} editable={false} />
                    <InputField label="שם משפחה" value={profile.lastName} editable={false} />
                    <InputField label="מספר זהות" value={profile.identityNumber || ''} editable={false} />
                    <InputField label="טלפון" value={profile.phoneNumber || ''} editable={false} />
                    <InputField label="מייל" value={profile.email} editable={false} />
                    <InputField label="מבחן תאוריה" value={theoryDisplayString} editable={false} />

                    <Text style={[styles.sectionTitle]}>כתובת</Text>

                    <InputField label="כתובת" value={fullAddress(profileText(profile.city), profileText(profile.street))} editable={false} />
                </View>

                <View style={styles.footerSection}>
                    <View style={styles.legalLinksWrapper}>
                        <TouchableOpacity onPress={() => navigation.navigate('LegalContent', { type: 'terms' })}>
                            <Text style={styles.legalLinkText}>תנאי שימוש</Text>
                        </TouchableOpacity>
                        <Text style={styles.legalDot}>•</Text>
                        <TouchableOpacity onPress={() => navigation.navigate('LegalContent', { type: 'privacy' })}>
                            <Text style={styles.legalLinkText}>מדיניות פרטיות</Text>
                        </TouchableOpacity>
                        <Text style={styles.legalDot}>•</Text>
                        <TouchableOpacity onPress={() => {
                            const rootNav = navigation.getParent() || navigation;
                            rootNav.navigate('SupportScreen');
                        }}>
                            <Text style={styles.legalLinkText}>תמיכה</Text>
                        </TouchableOpacity>
                    </View>

                    {profile.googleLinked === false && <GoogleAuthButton operation="link" onLinked={() => {
                        setProfile(current => current ? { ...current, googleLinked: true } : null);
                        void fetchProfile(false);
                    }} />}
                    {profile.googleLinked === true && <Text style={styles.googleLinked}>חשבון Google מקושר</Text>}
                    <TouchableOpacity style={styles.deleteAccountBtn} onPress={handleDeleteAccount} activeOpacity={0.7}>
                        <Text style={styles.deleteAccountText}>מחיקת חשבון לצמיתות</Text>
                        <Ionicons name="trash-outline" size={16} color="#FF4A4A" />
                    </TouchableOpacity>
                </View>

            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const InputField: React.FC<InputFieldProps> = ({ label, value, editable }) => (
    <View style={styles.rowContainer}>
        <Text style={styles.labelText}>{label}</Text>
        <Text style={styles.valueInput}>{displayProfileValue(value)}</Text>
    </View>
);

const styles = StyleSheet.create({
    googleLinked: { color: '#64748b', fontSize: 13, textAlign: 'right', marginBottom: 10 },
    container: { flex: 1, backgroundColor: '#fff' },
    scrollContent: { paddingBottom: 40 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingTop: 50, paddingBottom: 20, paddingHorizontal: 20 },
    headerTitle: { fontSize: 20, fontWeight: 'bold' },
    imageSection: { alignItems: 'center', marginVertical: 20, marginTop: 60 },
    imageContainer: { position: 'relative' },
    profileImage: { width: 110, height: 110, borderRadius: 55, backgroundColor: '#00C2E8' },
    initialsContainer: { justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#fff', overflow: 'hidden' },
    initialsText: { color: '#fff', fontSize: 45, fontWeight: 'bold', textAlign: 'center', includeFontPadding: false, textAlignVertical: 'center', paddingBottom: 5, lineHeight: 55 },
    cameraIconBadge: { position: 'absolute', right: 0, bottom: 5, backgroundColor: '#fff', borderRadius: 15, padding: 6 },
    actionButtonsContainer: { flexDirection: 'row', justifyContent: 'center', marginBottom: 10 },
    outlineButton: { borderWidth: 1, borderColor: '#00C2E8', borderRadius: 20, paddingVertical: 8, paddingHorizontal: 25 },
    outlineButtonText: { color: '#0194b1', fontSize: 14, fontWeight: '600' },
    formSection: { paddingHorizontal: 25 },
    sectionTitle: { fontSize: 16, fontWeight: 'bold', textAlign: 'right', marginBottom: 15, color: '#4ba1b2', marginTop: 50 },
    rowContainer: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', marginTop: 15, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: '#eee' },
    labelText: { fontSize: 14, color: '#727272', textAlign: 'right', width: 80 },
    valueInput: { fontSize: 14, fontWeight: '500', color: '#000000', flex: 1, textAlign: 'left' },
    teacherRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 5, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#eee' },
    teacherAvatar: { width: 30, height: 30, borderRadius: 18, marginLeft: 12 },
    avatarInitial: { color: '#fff', fontSize: 16, fontWeight: 'bold', textAlign: 'center', includeFontPadding: false, textAlignVertical: 'center', },
    avatarPlaceholder: { width: 30, height: 30, borderRadius: 18, backgroundColor: '#017f98', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
    modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
    modalContent: { backgroundColor: '#fff', width: '85%', maxHeight: '90%', borderRadius: 15, padding: 25, elevation: 10 },
    modalHeader: { fontSize: 18, fontWeight: 'bold', marginBottom: 20, textAlign: 'center' },
    modalInputWrapper: { flexDirection: 'row', alignItems: 'center', borderBottomColor: '#d7d7d7', borderBottomWidth: 1.5, marginBottom: 8, paddingHorizontal: 5 },
    modalInput: { flex: 1, paddingVertical: 8, textAlign: 'right', fontSize: 15, color: '#333' },
    theorySection: { width: '100%', marginTop: 5, marginBottom: 20 },
    theoryLabel: { fontSize: 15, fontWeight: '600', color: '#333', textAlign: 'right', marginBottom: 2 },
    theoryOptions: { flexDirection: 'row-reverse', justifyContent: 'flex-start', gap: 25, paddingVertical: 8 },
    theoryOption: { flexDirection: 'row-reverse', alignItems: 'center', gap: 7 },
    theoryOptionSelected: { opacity: 1 },
    theoryOptionText: { fontSize: 14, color: '#333' },
    errorText: { color: '#D32F2F', fontSize: 12, fontWeight: '500', textAlign: 'right', marginTop: 0.5, paddingRight: 5, },
    saveBtn: { backgroundColor: '#1A1A1A', height: 55, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
    saveBtnText: { color: '#FFF', fontWeight: 'bold', fontSize: 16 },
    cancelText: { color: '#01829b', fontWeight: '600', textAlign: 'center', marginTop: 15 },
    footerSection: { marginTop: 60, marginBottom: 50, alignItems: 'center', paddingHorizontal: 25 },
    legalLinksWrapper: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'center', marginBottom: 24, },
    legalLinkText: { fontSize: 13, color: '#6B7280', fontWeight: '400', },
    legalDot: { color: '#9CA3AF', marginHorizontal: 12, fontSize: 12, },
    deleteAccountBtn: { flexDirection: 'row-reverse', alignItems: 'center', opacity: 0.85 },
    deleteAccountText: { color: '#FF4A4A', fontSize: 13, fontWeight: '500', marginLeft: 6 },
});

export default ProfileScreen;