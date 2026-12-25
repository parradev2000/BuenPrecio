import { Linking, ScrollView, Text, View } from 'react-native';
import { Button, Card, Screen } from '../src/components/ui';

const RESPONSABLE = {
  name: 'Aurelio Parra Castro',
  email: 'aurelioparra756@gmail.com',
  phones: ['+53 58239510', '23 488012'],
};

function telHref(phone: string) {
  return `tel:${phone.replace(/[^+\d]/g, '')}`;
}

export default function ContactScreen() {
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingBottom: 24, gap: 12 }}>
        <Card>
          <Text className="text-base font-bold text-ink dark:text-slate-100">Responsable de la aplicación</Text>
          <View className="flex-row justify-between gap-3">
            <Text className="text-sm text-muted dark:text-slate-400">Nombre</Text>
            <Text className="shrink text-right text-sm font-semibold text-ink dark:text-slate-100">
              {RESPONSABLE.name}
            </Text>
          </View>
          <View className="flex-row justify-between gap-3">
            <Text className="text-sm text-muted dark:text-slate-400">Correo</Text>
            <Text className="shrink text-right text-sm font-semibold text-ink dark:text-slate-100">
              {RESPONSABLE.email}
            </Text>
          </View>
          <View className="flex-row justify-between gap-3">
            <Text className="text-sm text-muted dark:text-slate-400">Teléfonos</Text>
            <View className="shrink items-end">
              {RESPONSABLE.phones.map((phone) => (
                <Text key={phone} className="text-right text-sm font-semibold text-ink dark:text-slate-100">
                  {phone}
                </Text>
              ))}
            </View>
          </View>
        </Card>

        <Card>
          <Text className="text-base font-bold text-ink dark:text-slate-100">Contacto</Text>
          <Text className="text-sm text-muted dark:text-slate-400">
            Escríbenos por correo o teléfono ante cualquier duda o sugerencia.
          </Text>
          <Button
            variant="secondary"
            title={RESPONSABLE.email}
            onPress={() => Linking.openURL(`mailto:${RESPONSABLE.email}`)}
          />
          {RESPONSABLE.phones.map((phone) => (
            <Button key={phone} variant="secondary" title={phone} onPress={() => Linking.openURL(telHref(phone))} />
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}