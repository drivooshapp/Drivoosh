module.exports = ({ config }) => {
    const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
    if (!iosClientId) return config;
    const suffix = '.apps.googleusercontent.com';
    if (!iosClientId.endsWith(suffix)) throw new Error('Invalid Google iOS client ID');
    return {
        ...config,
        plugins: [
            ...(config.plugins ?? []),
            ['@react-native-google-signin/google-signin', {
                iosUrlScheme: 'com.googleusercontent.apps.' + iosClientId.slice(0, -suffix.length),
            }],
        ],
    };
};
