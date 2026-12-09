"use client";

import { motion } from "motion/react";
import { ArrowRight } from "@/components/icons";

export default function FinalCTA() {
  return (
    <section
      id="get-started"
      className="attentra-atmosphere attentra-atmosphere-strongest relative isolate overflow-hidden bg-[var(--color-background)] py-16 sm:py-32 lg:py-40"
    >
      {/* =========================================================
          ATMOSPHERE
          ========================================================= */}

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        {/* Main central glow */}
        <motion.div
          animate={{
            scale: [1, 1.08, 1],
            opacity: [0.35, 0.5, 0.35],
          }}
          transition={{
            duration: 8,
            repeat: Infinity,
            ease: "easeInOut",
          }}
          className="absolute left-1/2 top-[5%] h-[34rem] w-[34rem] -translate-x-1/2 attentra-blob rounded-full bg-[var(--color-accent-soft)] attentra-glow blur-[130px]"
        />

        {/* Secondary glow */}
        <div className="absolute bottom-[-18rem] left-1/2 h-[30rem] w-[30rem] -translate-x-1/2 attentra-blob rounded-full bg-[var(--color-accent-soft)] opacity-20 attentra-glow blur-[120px]" />
      </div>

      <div className="attentra-container relative z-10">
        {/* =========================================================
            MAIN CTA
            ========================================================= */}

        <div className="mx-auto max-w-5xl text-center">
          {/* Eyebrow */}

          <motion.div
            initial={{
              opacity: 0,
              y: 16,
            }}
            whileInView={{
              opacity: 1,
              y: 0,
            }}
            viewport={{
              once: true,
            }}
            transition={{
              duration: 0.6,
            }}
            className="flex items-center justify-center gap-2"
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--color-foreground-secondary)]">
              <span className="text-[var(--color-accent-deep)]">09</span> / Next step
            </p>
          </motion.div>

          {/* Headline */}

          <motion.h2
            initial={{
              opacity: 0,
              y: 25,
            }}
            whileInView={{
              opacity: 1,
              y: 0,
            }}
            viewport={{
              once: true,
            }}
            transition={{
              duration: 0.75,
              delay: 0.1,
            }}
            className="attentra-display mx-auto mt-7 max-w-5xl text-[var(--color-foreground)]"
          >
            Send your first
            <br />

            <span className="text-[var(--color-accent)]">
              routed request.
            </span>
          </motion.h2>

          {/* Description */}

          <motion.p
            initial={{
              opacity: 0,
              y: 18,
            }}
            whileInView={{
              opacity: 1,
              y: 0,
            }}
            viewport={{
              once: true,
            }}
            transition={{
              duration: 0.65,
              delay: 0.22,
            }}
            className="attentra-body mx-auto mt-7 max-w-2xl text-base sm:text-lg"
          >
            Sign in with Google, try a prompt in the Playground, then create
            an API key and call Attentra from your own code.
          </motion.p>

          {/* =======================================================
              BUTTONS
              ======================================================= */}

          <motion.div
            initial={{
              opacity: 0,
              y: 18,
            }}
            whileInView={{
              opacity: 1,
              y: 0,
            }}
            viewport={{
              once: true,
            }}
            transition={{
              duration: 0.65,
              delay: 0.34,
            }}
            className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
          >
            <a
              href="/signup"
              className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[var(--color-foreground)] px-6 py-3 text-sm font-medium text-white shadow-[0_10px_30px_rgba(0,0,0,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#202320] hover:shadow-[0_14px_35px_rgba(0,0,0,0.12)]"
            >
              Get started free

              <ArrowRight
                size={16}
                className="transition-transform duration-200 group-hover:translate-x-1"
              />
            </a>

            <a
              href="#how-it-works"
              className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[var(--color-border)] bg-white px-6 py-3 text-sm font-medium text-[var(--color-foreground)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--color-accent)]/30 hover:bg-[var(--color-accent-soft)]"
            >
              Review how routing works

              <ArrowRight
                size={15}
                className="text-[var(--color-foreground-secondary)] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[var(--color-accent)]"
              />
            </a>
          </motion.div>
        </div>

        {/* =========================================================
            THREE NEXT STEPS
            ========================================================= */}

        <motion.div
          initial={{
            opacity: 0,
            y: 20,
          }}
          whileInView={{
            opacity: 1,
            y: 0,
          }}
          viewport={{
            once: true,
          }}
          transition={{
            duration: 0.65,
            delay: 0.45,
          }}
          className="mx-auto mt-16 grid max-w-5xl border-t border-[var(--color-foreground)] text-left sm:mt-20 sm:grid-cols-3"
        >
          <Principle
            n="01"
            title="Create your account"
            description="Google sign-in. No credit card, no setup."
          />

          <Principle
            n="02"
            title="Try the Playground"
            description="See which model was chosen, why, and the calculated cost."
          />

          <Principle
            n="03"
            title="Call the API"
            description='Create a key and use the OpenAI SDK with model "auto".'
          />
        </motion.div>

      </div>
    </section>
  );
}

/* ===============================================================
   PRINCIPLE
   =============================================================== */

function Principle({ n, title, description }: { n: string; title: string; description: string }) {
  return (
    <div className="min-w-0 border-b border-[var(--color-border)] py-7 sm:border-b-0 sm:pr-8 sm:[&+div]:border-l sm:[&+div]:pl-8">
      <span className="font-reservation text-4xl leading-none tracking-[-0.04em] text-[var(--color-accent)]">{n}</span>
      <h3 className="mt-5 text-base font-semibold text-[var(--color-foreground)]">{title}</h3>
      <p className="mt-2 text-sm leading-6 text-[var(--color-foreground-secondary)]">{description}</p>
    </div>
  );
}
