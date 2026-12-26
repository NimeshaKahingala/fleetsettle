import { Component, createRef, type ReactNode } from "react";

interface KeepsHeightProps {
  /** The day whose card is inside. When it changes, another day's card takes this place. */
  day: string;
  /** A height to start from, in CSS px, for a card that follows one already measured. */
  initialHeight?: number;
  children: ReactNode;
}

/**
 * M-50: the place of one of today's cards. After midnight the new day's card
 * must first be read; until then, and after, this is never shorter than the
 * card that was here, so nothing below it moves up under a finger.
 *
 * A class because `getSnapshotBeforeUpdate` is React's only way to measure
 * what is about to be replaced, and it sets the height before the next paint.
 */
export class KeepsHeight extends Component<KeepsHeightProps, { minHeight: number | undefined }> {
  override state = { minHeight: this.props.initialHeight };
  private readonly place = createRef<HTMLDivElement>();

  override getSnapshotBeforeUpdate(before: KeepsHeightProps): number | null {
    if (before.day === this.props.day) return null;
    return this.place.current?.getBoundingClientRect().height ?? null;
  }

  override componentDidUpdate(_before: KeepsHeightProps, _state: unknown, height: number | null) {
    if (height !== null) this.setState({ minHeight: height });
  }

  override render() {
    return (
      // A grid, so the card fills the height; hidden while empty, or it would add a gap.
      <div
        ref={this.place}
        className="grid grid-cols-1 empty:hidden"
        style={{ minHeight: this.state.minHeight }}
      >
        {this.props.children}
      </div>
    );
  }
}
