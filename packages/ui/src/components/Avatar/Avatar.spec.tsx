import { fireEvent, render, screen } from '@testing-library/react';
import { Avatar } from './Avatar';

describe('Avatar', () => {
  it('renders initials from a full name when no image is given', () => {
    render(<Avatar name="Nguyễn Văn A" />);
    expect(screen.getByText('NA')).toBeInTheDocument();
  });

  it('renders a single initial for a one-word name', () => {
    render(<Avatar name="Admin" />);
    expect(screen.getByText('A')).toBeInTheDocument();
  });

  it('renders an image with accessible alt text when src is given', () => {
    render(<Avatar name="Nguyễn Văn A" src="https://example.com/a.png" />);
    expect(screen.getByRole('img', { name: 'Nguyễn Văn A' })).toBeInTheDocument();
  });

  it('shows the mascot character instead of the photo or initials when one is given', () => {
    render(<Avatar name="Nguyễn Văn A" src="https://example.com/a.png" character="fox" />);
    const img = screen.getByRole('img', { name: 'Nguyễn Văn A' });
    expect(img).toHaveStyle({ backgroundImage: 'url(/mascots/fox-directions.webp)' });
    expect(screen.queryByText('NA')).not.toBeInTheDocument();
    expect(img.querySelector('img')).toBeNull();
  });

  it('renders an animated character facing forward at rest, same sprite sheet as the static one', () => {
    render(<Avatar name="Nguyễn Văn A" character="fox" animated />);
    const img = screen.getByRole('img', { name: 'Nguyễn Văn A' });
    expect(img).toHaveStyle({
      backgroundImage: 'url(/mascots/fox-directions.webp)',
      backgroundPosition: '50% 50%',
    });
  });

  it.each([
    ['a character', { character: 'fox' }],
    ['an animated character', { character: 'fox', animated: true }],
    ['a photo', { src: 'https://example.com/a.png' }],
    ['initials', {}],
  ])('shows the name in a tooltip while the pointer is over %s', (_, extra) => {
    const { container } = render(<Avatar name="Nguyễn Văn A" {...extra} />);
    const face = container.firstElementChild!;
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.pointerEnter(face);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Nguyễn Văn A');

    fireEvent.pointerLeave(face);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('hides the tooltip when the page scrolls', () => {
    const { container } = render(<Avatar name="Trần Bích" character="fox" />);
    fireEvent.pointerEnter(container.firstElementChild!);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.scroll(window);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
