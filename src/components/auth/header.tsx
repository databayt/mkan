interface HeaderProps {
  label: string;
};

export const Header = ({
  label,
}: HeaderProps) => {
  return <h1 className="auth-title">{label}</h1>;
};
