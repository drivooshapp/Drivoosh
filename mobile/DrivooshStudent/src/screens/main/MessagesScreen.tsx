import { markTutorNoteSeen } from '../../utils/tutorNoteRead';
import apiClient from '@/src/api/apiClient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Platform, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface TutorNote {
  id: string;
  tutorId: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

type Notice = { id: string; bookingId?: string; type?: string; readAt?: string; content: string; title: string; status: 'pending' | 'resolved'; createdAt: string };

export default function StudentMessagesScreen({ navigation }: any) {
  const noticeRequest = useRef(0);
  const notesRequest = useRef(0);
  const [notesError, setNotesError] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const unread = notices.filter(notice => !notice.readAt && notice.status === 'pending').length;
  const [noticeError, setNoticeError] = useState(false);
  const [notes, setNotes] = useState<TutorNote[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const fetchNotes = useCallback(async () => {
    const request = ++notesRequest.current;
    try {
      const res = await apiClient.get<TutorNote[]>(`/tutorNote/allNotes`);
      if (request !== notesRequest.current) return;
      setNotes(res.data);
      setNotesError(false);
      if (res.data[0]) await markTutorNoteSeen(res.data[0]);
    } catch (err: any) {
      if (request !== notesRequest.current) return;
      if (err.response?.status === 403) { setNotes([]); setNotesError(false); }
      else setNotesError(true);
    } finally {
      if (request === notesRequest.current) setLoading(false);
    }
  }, []);

  const fetchNotices = useCallback(async () => {
    const request = ++noticeRequest.current;
    try {
      const { data } = await apiClient.get('/notification/student');
      if (request !== noticeRequest.current) return;
      setNotices(data.notifications);
      setNoticeError(false);
    } catch {
      if (request === noticeRequest.current) setNoticeError(true);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void fetchNotes();
    void fetchNotices();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        void fetchNotes();
        void fetchNotices();
      }
    });
    return () => { noticeRequest.current++; notesRequest.current++; subscription.remove(); };
  }, [fetchNotes, fetchNotices]));

  const onRefresh = async () => {
    setRefreshing(true);
    try { await Promise.all([fetchNotes(), fetchNotices()]); }
    finally { setRefreshing(false); }
  };

  const openNotice = async (notice: Notice) => {
    if (notice.status === 'pending') {
      noticeRequest.current++;
      try {
        await apiClient.put(`/notification/student/${notice.id}/read`);
        setNotices(current => current.map(item => item.id === notice.id ? { ...item, status: 'resolved', readAt: new Date().toISOString() } : item));
      } catch { setNoticeError(true); }
    }
    if (!notice.bookingId) return;
    if (notice.type === 'BOOKING_CONFIRMED') navigation.navigate('Home', { alertBookingId: notice.bookingId });
    else navigation.navigate('History', { cancelledBookingId: notice.bookingId });
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerBar}>
        <Text style={styles.headerTitle}>לוח עדכונים</Text>
        <Text style={styles.headerSubtitle}>הודעות, שינויים ועדכונים שוטפים מהמורה שלך</Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="small" color="#019cbb" />
        </View>
      ) : (
        <FlatList
          data={notes}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={["#019cbb"]} tintColor="#019cbb" />
          }
          ListHeaderComponent={<>
            {notesError && <Text style={styles.headerSubtitle}>טעינת ההודעות נכשלה. משכו לרענון.</Text>}
            {!!unread && <Text style={styles.headerSubtitle}>{unread} התראות אישיות חדשות</Text>}
            {noticeError && <Text style={styles.headerSubtitle}>טעינת ההתראות נכשלה. משכו לרענון.</Text>}
            {notices.map(notice => (
              <TouchableOpacity key={notice.id} style={styles.card} onPress={() => openNotice(notice)}>
                <Text style={styles.cardText}>{notice.status === 'pending' ? '● ' : ''}{notice.title || 'עדכון שיעור'}</Text>
                <Text style={styles.cardText}>{notice.content}</Text>
                <Text style={styles.cardDate}>{new Date(notice.createdAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}</Text>
              </TouchableOpacity>
            ))}
          </>}
          ListEmptyComponent={notices.length || noticeError || notesError ? null :
            <View style={styles.emptyContainer}>
              <MaterialCommunityIcons name="bell-outline" size={60} color="#94A3B8" />
              <Text style={styles.emptyTitle}>אין עדכונים חדשים</Text>
              <Text style={styles.emptySubtitle}>כשהמורה שלך יפרסם הודעה או עדכון, הם יופיעו כאן.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.dateBadge}>
                  <Text style={styles.cardDate}>
                    {new Date(item.createdAt).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' })}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardText}>{item.content}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FAFAFA' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  headerBar: { paddingHorizontal: 24, paddingTop: Platform.OS === 'ios' ? 60 : 24, paddingBottom: 12 },
  headerTitle: { fontSize: 24, fontWeight: '800', color: '#0F172A', textAlign: 'right', letterSpacing: -0.5 },
  headerSubtitle: { fontSize: 13, color: '#64748B', textAlign: 'right', marginTop: 4, lineHeight: 18 },
  list: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 40, flexGrow: 1 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 20, padding: 18, marginBottom: 14, borderWidth: 1, borderColor: '#e3e3e3' },
  cardHeader: { flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  dateBadge: { backgroundColor: '#F8FAFC', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#F1F5F9' },
  cardDate: { fontSize: 11, color: '#64748B', fontWeight: '600' },
  cardText: { fontSize: 14.5, color: '#334155', textAlign: 'right', lineHeight: 23, fontWeight: '400' },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: '#1E293B', marginTop: 16, textAlign: 'center' },
  emptySubtitle: { fontSize: 14, color: '#94A3B8', marginTop: 6, textAlign: 'center', lineHeight: 20 }
});