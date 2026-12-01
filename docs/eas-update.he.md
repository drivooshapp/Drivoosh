# Drivoosh — תחזוקת EAS Update ל־Android

מריצים את פקודות EAS מתוך תיקיית האפליקציה הרלוונטית. לכל אפליקציה פרויקט EAS, משתני סביבה, עדכונים וחתימה משלה.

## הגדרה חד־פעמית

- מזהי פרויקטי EAS הקיימים כבר מוגדרים ב־`app.json` של כל אפליקציה. הכתובת `updates.url` מפנה לפרויקט של אותה אפליקציה.
- בכל אפליקציה הריצו `eas project:info` ואמתו את שם הפרויקט והמזהה לפני בנייה או פרסום. בדקו באמצעות `eas channel:view preview` ו־`eas channel:view production` שכל ערוץ מקושר לענף המיועד לו. אם ערוץ חסר, הריצו `eas channel:create preview` או `eas channel:create production` לפי הצורך, ובדקו את הקישור.
- ב־Expo Dashboard → Environment variables של **כל פרויקט בנפרד**, בחרו בסביבת `production` והגדירו `EXPO_PUBLIC_URL_SERVER` לכתובת ה־HTTPS של השרת עם `/api`, ו־`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` למזהה ה־Web OAuth של אותה אפליקציה. הגדירו את הערכים הזמינים לייצוא בצד הלקוח כ־`plaintext`. אמתו גם את ערכי `preview` באותו פרויקט. משתני `EXPO_PUBLIC_*` נכנסים ל־bundle וגלויים למשתמשי האפליקציה.
- בדקו פעם אחת בכל פרויקט את מספר הגרסה המרוחק מול ה־`versionCode` הגבוה ביותר שכבר הותקן או הופץ. אפשר לקבל את המספר מ־`eas build:version:get --platform android --profile production`. אם המספר המרוחק טרם אותחל או נמוך מדי, אתחלו אותו באמצעות `eas build:version:set --platform android --profile production` לערך הגבוה ביותר שכבר הופץ. EAS יקדם את המספר בבנייה הבאה. התקנה מעל אפליקציה קיימת דורשת גם מזהה חבילה ואישור חתימה תואמים. חתימת Google Play App Signing עשויה להיות שונה מחתימת ה־APK הישיר.

## בדיקת התאמה ופרסום

השתמשו ב־checkout נקי של הקומיט המיועד לפרסום, והריצו `npm ci` מתוך האפליקציה. ה־`package-lock.json` הוא קובץ הנעילה היחיד בכל אפליקציה ומשמש גם בבנייה בענן וגם בייצוא מקומי. שמרו על אותה סביבת EAS ואותן הגדרות נייטיב ומערכת תלויות של הבילד שמקבל את העדכון.

```sh
eas env:exec preview "npx expo-updates runtimeversion:resolve --platform android"
eas env:exec production "npx expo-updates runtimeversion:resolve --platform android"
eas build:view BUILD_ID --json
```

השוו את ה־runtime שהפקודה מחזירה ל־runtime ב־Build Details של כל APK או AAB שמיועד לקבל את העדכון. אם הם שונים, בדקו את הקומיט, המנעול, בחירת הסביבה והגדרות Expo שמשתנות בין סביבות. אפשר להפיק גם את מקורות הטביעה עם `npx expo-updates runtimeversion:resolve --platform android --debug` בתוך אותה סביבה, ולהשוות מול הבילד ב־EAS. אם יש הבדל בין חישוב מקומי ב־Windows לבין בילד בענן, השוו גם מ־checkout נקי ב־Linux עם אותו lockfile ומשתני סביבה. אם השתנתה התצורה הנייטיבית, בונים גרסה חדשה לאותו ערוץ. אין לקבוע ידנית runtime של בילד אחר.

פרסום לבדיקה, מתוך `mobile/DrivooshStudent` או `mobile/DrivooshTutor`:

```sh
eas update --channel preview --platform android --environment preview --message "Describe the change"
```

התקינו את בילד ה־preview עם ה־runtime התואם, פתחו את האפליקציה כדי להוריד את העדכון ופתחו מחדש כדי לבדוק אותו. הבדיקה והקידום נעשים בנפרד לכל אפליקציה.

עדכון שמקודם שומר את ה־bundle המקורי ואת ערכי הסביבה שהוטמעו בו. אם `preview` ו־`production` משתמשים בערכים שונים, הכינו מועמד עם **ערכי production** ובדקו אותו בערוץ הפנימי `preview` לפני הקידום. המועמד יפנה לשרת הייצור, ולכן השתמשו בחשבונות בדיקה מאושרים בלבד ובדקו שלבילד הפנימי יש runtime מתאים.

```sh
eas update --channel preview --platform android --environment production --message "Production candidate"
eas update:republish --group VERIFIED_GROUP_ID --destination-channel production
```

אם הערכים זהים, אפשר לקדם ישירות את מזהה קבוצת העדכון שאומתה ב־preview. לפני הקידום ודאו שוב התאמה לבילד production. אפשר גם לבצע פרסום ישיר מאושר עם `eas update --channel production --platform android --environment production --message "Describe the change"`.

לחזרה לקבוצת עדכון תקינה באותו runtime, הריצו `eas update:republish --group LAST_GOOD_GROUP_ID --destination-channel production`. אם גרסת הבילד המובנית היא הגרסה התקינה היחידה, אפשר לפרסם הוראת חזרה אליה באמצעות `eas update:roll-back-to-embedded --channel production --platform android --runtime-version AFFECTED_RUNTIME`. בדקו פתיחה מחדש במכשיר לאחר החזרה.

## בניית Android

הריצו מתוך **כל אחת** משתי תיקיות האפליקציה:

```sh
eas build --platform android --profile preview
eas build --platform android --profile production-apk
eas build --platform android --profile production
```

`preview` בונה APK פנימי לערוץ הבדיקה. `production-apk` בונה APK להתקנה ישירה בערוץ production. `production` מפיק AAB לערוץ production. השתמשו בתעודת החתימה הקיימת לכל אפליקציה. שינוי בערוץ המוטמע, שינוי Expo SDK, תלויות נייטיב, תוספים, הרשאות או כל שינוי שמשנה את טביעת ה־runtime מחייב בילד חדש. עדכון OTA תואם יכול להחליף JavaScript ומשאבים באותו runtime.

Expo בודק עדכונים בעת פתיחה ברקע. האפליקציה יכולה להיפתח מיד מהעותק שבמטמון או מהעותק המובנה אם שירות העדכונים אינו זמין.

- [השוואת Runtime ואבחון](https://docs.expo.dev/eas-update/debug/)
- [קידום עדכונים](https://docs.expo.dev/eas-update/deployment/)
- [משתני סביבה ב־EAS](https://docs.expo.dev/eas/environment-variables/usage/)
