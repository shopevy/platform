import { Fragment } from 'react'

/** A DNS name that wraps only after a dot, never inside a label (#2143); `<wbr>` is not copied with the text. */
export const DnsName = ({ name }: { name: string }) => (
  <code className="df-dns-name">
    {name.split('.').map((label, index) => (
      <Fragment key={index}>
        {index > 0 && (
          <>
            .<wbr />
          </>
        )}
        {label}
      </Fragment>
    ))}
  </code>
)
