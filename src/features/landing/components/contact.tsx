import { type FormEvent, useRef, useState } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { fade, fromRight } from "@/lib/motion/public-motion";
import { cn } from "@/lib/utils";

import { PLACEHOLDERS } from "../landing.constants";
import { type ContactForm, contactErrors, contactMailto } from "../landing.logic";
import { Band, Eyebrow, IconTile, Marked, Title } from "./landing-ui";

const FIELDS = [
  { name: "name", type: "text", max: 120 },
  { name: "email", type: "email", max: 254 },
  // Email apps cut off a very long link, so the message is kept short.
  { name: "message", type: "textarea", max: 1500 },
] as const;

const fieldLook =
  "w-full rounded-[12px] border border-ln-field bg-white px-4 py-3.5 text-[16px] font-medium placeholder:text-[#757575] aria-invalid:border-[#b3543e]";

const ERRORS = {
  name: "landing.contact.errName",
  email: "landing.contact.errEmail",
  message: "landing.contact.errMessage",
} as const;

function ContactUs({ address }: { address: string }) {
  const t = useT();
  const form = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<ContactForm>({ name: "", email: "", message: "" });
  const [errors, setErrors] = useState<(keyof ContactForm)[]>([]);
  const [opened, setOpened] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const missing = contactErrors(values);
    setErrors(missing);
    setOpened(missing.length === 0);
    if (missing.length) {
      form.current?.querySelector<HTMLElement>(`[name="${missing[0]}"]`)?.focus();
      return;
    }
    window.location.assign(
      contactMailto(address, t("landing.contact.subject", { name: values.name.trim() }), values),
    );
  };

  return (
    <form
      ref={form}
      {...fromRight(1)}
      noValidate
      onSubmit={submit}
      aria-labelledby="contact-title"
      className="flex min-w-0 flex-col gap-[18px] rounded-[24px] border border-ln-line bg-ln-page p-[22px] lg:rounded-[28px] lg:p-9"
    >
      <h3 id="contact-title" className="text-[24px] font-extrabold tracking-normal">
        {t("landing.contact.formTitle")}
      </h3>
      {PLACEHOLDERS.replyTime && (
        <p className="-mt-2 text-[15px] text-ln-body">
          {t("landing.contact.formBody", { replyTime: PLACEHOLDERS.replyTime })}
        </p>
      )}
      {FIELDS.map(({ name, type, max }) => {
        const wrong = errors.includes(name);
        const props = {
          id: `contact-${name}`,
          name,
          maxLength: max,
          value: values[name],
          placeholder: t(`landing.contact.${name}Placeholder`),
          "aria-invalid": wrong || undefined,
          "aria-describedby": wrong ? `contact-${name}-error` : undefined,
          onChange: (e: { target: { value: string } }) => {
            setValues({ ...values, [name]: e.target.value });
            setErrors(errors.filter((f) => f !== name));
            setOpened(false);
          },
          className: fieldLook,
        };
        return (
          <div key={name} className="flex flex-col gap-1.5 text-[14px] font-bold">
            <label htmlFor={props.id}>{t(`landing.contact.${name}`)}</label>
            {type === "textarea" ? (
              <textarea rows={4} {...props} />
            ) : (
              <input type={type} autoComplete={name} {...props} />
            )}
            {wrong && (
              <span
                id={`contact-${name}-error`}
                className="text-[13px] font-semibold text-[#8a2e1e]"
              >
                {t(ERRORS[name])}
              </span>
            )}
          </div>
        );
      })}
      <button
        type="submit"
        className="ln-btn rounded-[14px] bg-ln-green p-4 text-[17px] font-extrabold text-white"
      >
        {t("landing.contact.send")}
      </button>
      <p role="status" className="text-[14px] font-semibold text-ln-green empty:hidden">
        {opened && t("landing.contact.sent")}
      </p>
    </form>
  );
}

/** Why Linara exists and, once there is an address, how to reach it. */
export function Contact() {
  const t = useT();
  const { contactEmail, city } = PLACEHOLDERS;
  const line = "flex items-center gap-3 text-[16px] font-bold text-ln-ink";
  return (
    <Band id="contact" className="bg-white">
      <div
        className={cn(
          "grid gap-8",
          contactEmail && "lg:grid-cols-[minmax(0,562fr)_minmax(0,614fr)] lg:items-start lg:gap-16",
        )}
      >
        <div {...fade()} className="flex max-w-[760px] min-w-0 flex-col gap-5">
          <Eyebrow>{t("landing.contact.eyebrow")}</Eyebrow>
          <Title text={t("landing.contact.title")} className="lg:text-[clamp(34px,3.06vw,44px)]" />
          <p className="text-[16px] leading-[1.6] text-ln-body lg:text-[18px]">
            <Marked text={t("landing.contact.body1")} />
          </p>
          <p className="text-[16px] leading-[1.6] text-ln-body lg:text-[18px]">
            <Marked text={t("landing.contact.body2")} />
          </p>
          {(contactEmail || city) && (
            <div className="flex flex-col gap-3.5 pt-2">
              {contactEmail && (
                <a href={`mailto:${contactEmail}`} className={line}>
                  <IconTile name="mail" tone="cream" size={18} />
                  {contactEmail}
                </a>
              )}
              {city && (
                <span className={line}>
                  <IconTile name="pin" tone="sage" size={18} />
                  {t("landing.contact.place", { city })}
                </span>
              )}
            </div>
          )}
        </div>
        {contactEmail && <ContactUs address={contactEmail} />}
      </div>
    </Band>
  );
}
