import { Modal, type ModalProps } from 'react-native';
import { ChristmasScene } from '../features/christmas/ChristmasDecorations';
import { useChristmasEnabled } from '../features/christmas/christmas.store';

export type AppModalProps = ModalProps & {
  christmasDecoration?: boolean;
};

export function AppModal({ children, visible = true, christmasDecoration = true, ...props }: AppModalProps) {
  const christmas = useChristmasEnabled();
  return (
    <Modal {...props} visible={visible}>
      {children}
      {visible && christmas && christmasDecoration && <ChristmasScene modal />}
    </Modal>
  );
}
