import axios from 'axios';
import { clearSession, getSessionToken } from './session';

declare const process: { env: Record<string, string | undefined> };


const BASE_URL = (__DEV__ ? process.env.EXPO_PUBLIC_LOCAL_URL_SERVER : undefined) ||
    process.env.EXPO_PUBLIC_URL_SERVER;


const apiClient = axios.create({
    baseURL: BASE_URL,
    allowAbsoluteUrls: false,
    timeout: 30000,
    headers: {
        'Content-Type': 'application/json',
    },
});

apiClient.interceptors.request.use(
    async (config) => {
        const token = await getSessionToken();
        if (token) {
            config.headers.Authorization = `Bearer ${token}`;
        }
        return config;
    },
    (error) => {
        return Promise.reject(error);
    }
);

apiClient.interceptors.response.use(
    (response) => response,
    async (error) => {
        const sentToken = error.config?.headers?.Authorization;
        const path = error.config?.url;
        if (error.response?.status === 401 && sentToken &&
            !['/user/login', '/user/forgotPassword', '/user/resetPassword', '/user/register'].includes(path) &&
            sentToken === `Bearer ${await getSessionToken()}`) await clearSession();
        return Promise.reject(error);
    }
);

export default apiClient;