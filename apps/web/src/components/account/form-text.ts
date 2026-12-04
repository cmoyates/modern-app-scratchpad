// A text field's value from submitted form data ("" if absent or a file).
export const formText = (form: FormData, name: string) => {
  const value = form.get(name);

  return value instanceof File ? "" : (value ?? "");
};
