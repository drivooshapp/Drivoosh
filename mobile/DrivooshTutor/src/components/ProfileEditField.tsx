import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from 'react-native';

// Idle fields have no native text responder. A tap opens the real input; a drag
// can go directly to the enclosing ScrollView.
export default function ProfileEditField(props: TextInputProps) {
    const [editing, setEditing] = useState(false);
    if (editing) {
        return <TextInput {...props} autoFocus scrollEnabled={false} onBlur={event => {
            setEditing(false);
            props.onBlur?.(event);
        }} />;
    }
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={props.accessibilityLabel ?? props.placeholder}
            accessibilityValue={{ text: props.value }} onPress={() => setEditing(true)} style={styles.field}>
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.field}>
                <TextInput {...props} accessible={false} editable={false} caretHidden scrollEnabled={false} />
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({ field: { flex: 1 } });
